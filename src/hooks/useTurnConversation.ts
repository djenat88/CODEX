import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { EncounterDialog } from '../types/ugc';
import type { TurnCard } from '../types/turn';
import { mockGenerateNpcReply } from '../services/mock/mockAi';
import { mockSpeechToText } from '../services/mock/mockStt';
import { mockSpeak, stopSpeaking } from '../services/mock/mockTts';

export type TutorCard = { turnId: number; text: string };

export type UseTurnConversationOptions = {
  initial?: {
    turns: TurnCard[];
    tutorCards: TutorCard[];
  };
  onUpdate?: (snapshot: { turns: TurnCard[]; tutorCards: TutorCard[] }) => void;
};

export function useTurnConversation(encounter: EncounterDialog, options?: UseTurnConversationOptions) {
  const [turns, setTurns] = useState<TurnCard[]>(options?.initial?.turns ?? []);
  const [tutorCards, setTutorCards] = useState<TutorCard[]>(options?.initial?.tutorCards ?? []);

  const [isProcessing, setIsProcessing] = useState(false);
  const processingRef = useRef(false);

  const lastTurn = turns[turns.length - 1];

  const isLocked = useMemo(() => {
    if (isProcessing) return true;
    if (!lastTurn) return false;
    return !['DONE', 'ERROR'].includes(lastTurn.state);
  }, [isProcessing, lastTurn]);

  const nextTurnId = useMemo(() => {
    if (turns.length === 0) return 0;
    return Math.max(...turns.map((t) => t.turnId)) + 1;
  }, [turns]);

  const ensureOpeningLine = useCallback(async () => {
    if (turns.length > 0) return;

    if (processingRef.current) return;
    processingRef.current = true;
    setIsProcessing(true);

    try {
      const result = await mockGenerateNpcReply({
        encounter,
        turnIndex: 0,
        playerText: '',
      });

      const opening: TurnCard = {
        turnId: 0,
        playerTranscript: null,
        npcText: result.npcText,
        state: 'SPEAKING',
      };

      setTurns([opening]);
      await mockSpeak(result.npcText);

      setTurns((prev) =>
        prev.map((t) => (t.turnId === 0 ? { ...t, state: 'DONE' } : t))
      );
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
    }
  }, [encounter, turns.length]);

  useEffect(() => {
    void ensureOpeningLine();
    return () => {
      stopSpeaking();
    };
  }, [ensureOpeningLine]);

  useEffect(() => {
    options?.onUpdate?.({ turns, tutorCards });
  }, [options, turns, tutorCards]);

  const processPlayerAudio = useCallback(
    async (audioUri: string) => {
      if (isLocked) return;
      processingRef.current = true;
      setIsProcessing(true);

      const turnId = nextTurnId;
      const base: TurnCard = {
        turnId,
        playerAudioUri: audioUri,
        playerTranscript: null,
        npcText: null,
        state: 'RECORDED',
      };

      setTurns((prev) => [...prev, base]);

      try {
        setTurns((prev) =>
          prev.map((t) => (t.turnId === turnId ? { ...t, state: 'UPLOADING' } : t))
        );
        const transcript = await mockSpeechToText(audioUri);

        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId
              ? { ...t, playerTranscript: transcript, state: 'THINKING' }
              : t
          )
        );

        const ai = await mockGenerateNpcReply({
          encounter,
          turnIndex: turnId,
          playerText: transcript,
        });

        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId ? { ...t, npcText: ai.npcText, state: 'SPEAKING' } : t
          )
        );

        if (ai.tutorFeedback) {
          setTutorCards((prev) => [...prev, { turnId, text: ai.tutorFeedback! }]);
        }

        await mockSpeak(ai.npcText);

        setTurns((prev) =>
          prev.map((t) => (t.turnId === turnId ? { ...t, state: 'DONE' } : t))
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId ? { ...t, state: 'ERROR', errorMessage: msg } : t
          )
        );
      } finally {
        processingRef.current = false;
        setIsProcessing(false);
      }
    },
    [encounter, isLocked, nextTurnId]
  );

  const reset = useCallback(() => {
    stopSpeaking();
    processingRef.current = false;
    setTurns([]);
    setTutorCards([]);
  }, []);

  const hydrate = useCallback((snapshot: { turns: TurnCard[]; tutorCards: TutorCard[] }) => {
    stopSpeaking();
    processingRef.current = false;
    setIsProcessing(false);
    setTurns(snapshot.turns);
    setTutorCards(snapshot.tutorCards);
  }, []);

  return {
    turns,
    tutorCards,
    isLocked,
    processPlayerAudio,
    reset,
    hydrate,
  };
}
