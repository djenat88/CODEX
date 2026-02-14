import { Platform } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { EncounterDialog } from '../types/ugc';
import type { TurnCard } from '../types/turn';
import { generateNpcReply } from '../services/openai/chatgpt';
import type { EncounterLocationContext } from '../services/openai/chatgpt';
import { mockSpeechToText } from '../services/mock/mockStt';
import { mockSpeak, stopSpeaking } from '../services/mock/mockTts';

type PlayerAudioInput = { uri: string; sttKey?: string };

export type TutorCard = { turnId: number; text: string };

export type UseTurnConversationOptions = {
  initial?: {
    turns: TurnCard[];
    tutorCards: TutorCard[];
  };
  onUpdate?: (snapshot: { turns: TurnCard[]; tutorCards: TutorCard[] }) => void;
  context?: EncounterLocationContext;
  memoryTurns?: TurnCard[];
};

export function useTurnConversation(encounter: EncounterDialog, options?: UseTurnConversationOptions) {
  const [turns, setTurns] = useState<TurnCard[]>(options?.initial?.turns ?? []);
  const [tutorCards, setTutorCards] = useState<TutorCard[]>(options?.initial?.tutorCards ?? []);
  
  // Keep a ref to the latest turns for reading in callbacks
  const turnsRef = useRef(turns);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  // EncounterScreen loads saved conversation async. We defer the opening line until
  // the screen tells us hydration is finished (whether it found saved data or not).
  const [isReady, setIsReady] = useState(false);
  const skipOpeningLineRef = useRef(false);

  // Used to cancel in-flight async work when we hydrate/reset/unmount.
  const sessionRef = useRef(0);

  const [isProcessing, setIsProcessing] = useState(false);
  const processingRef = useRef(false);

  const lastTurn = turns[turns.length - 1];

  const currentState = lastTurn?.state ?? 'IDLE';

  const isLocked = useMemo(() => {
    if (isProcessing) return true;
    if (!lastTurn) return false;
    // Web TTS may be blocked by autoplay/user-gesture policies.
    // Do not hard-lock input just because NPC is "SPEAKING".
    if (Platform.OS === 'web' && lastTurn.state === 'SPEAKING') return false;
    return !['DONE', 'ERROR'].includes(lastTurn.state);
  }, [isProcessing, lastTurn]);

  const nextTurnId = useMemo(() => {
    if (turns.length === 0) return 0;
    return Math.max(...turns.map((t) => t.turnId)) + 1;
  }, [turns]);

  const ensureOpeningLine = useCallback(async () => {
    if (!isReady) return;
    if (skipOpeningLineRef.current) return;
    if (turns.length > 0) return;

    if (processingRef.current) return;
    processingRef.current = true;
    setIsProcessing(true);

    const session = sessionRef.current;
    try {
      const result = await generateNpcReply({
        encounter,
        turnIndex: 0,
        playerText: '',
        conversationHistory: [],
        locationContext: options?.context,
      });

      if (sessionRef.current !== session) return;

      const opening: TurnCard = {
        turnId: 0,
        playerTranscript: null,
        npcText: result.npcText,
        state: 'SPEAKING',
      };

      setTurns([opening]);
      if (Platform.OS === 'web') {
        // Web: don't await TTS (it may be blocked); unlock immediately.
        void mockSpeak(result.npcText);
        setTurns((prev) => prev.map((t) => (t.turnId === 0 ? { ...t, state: 'DONE' } : t)));
      } else {
        await mockSpeak(result.npcText);

        if (sessionRef.current !== session) return;

        setTurns((prev) =>
          prev.map((t) => (t.turnId === 0 ? { ...t, state: 'DONE' } : t))
        );
      }
    } finally {
      if (sessionRef.current === session) {
        processingRef.current = false;
        setIsProcessing(false);
      }
    }
  }, [encounter, isReady, options?.context]);

  // Run opening line whenever we're ready and there are no turns.
  // (Important: some navigation flows keep the screen mounted; avoid one-time flags.)
  useEffect(() => {
    if (!isReady) return;
    if (turns.length > 0) return;
    void ensureOpeningLine();
  }, [ensureOpeningLine, isReady, turns.length]);

  // Cleanup only on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      sessionRef.current += 1;
      processingRef.current = false;
      setIsProcessing(false);
      skipOpeningLineRef.current = false;
    };
  }, []);

  useEffect(() => {
    options?.onUpdate?.({ turns, tutorCards });
  }, [turns, tutorCards, options?.onUpdate]);

  const processPlayerAudio = useCallback(
    async (audio: PlayerAudioInput) => {
      if (processingRef.current) throw new Error('Busy: already processing a turn');
      if (isLocked) throw new Error('Busy: wait for the current turn to finish');

      processingRef.current = true;
      setIsProcessing(true);

      const session = sessionRef.current;

      const turnId = nextTurnId;
      const base: TurnCard = {
        turnId,
        playerAudioUri: audio.uri,
        playerAudioSttKey: audio.sttKey,
        playerTranscript: null,
        npcText: null,
        state: 'RECORDED',
      };

      setTurns((prev) => [...prev, base]);

      try {
        if (sessionRef.current !== session) return;
        setTurns((prev) =>
          prev.map((t) => (t.turnId === turnId ? { ...t, state: 'UPLOADING' } : t))
        );
        const transcript = await mockSpeechToText(audio.sttKey ?? audio.uri);

        if (sessionRef.current !== session) return;

        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId
              ? { ...t, playerTranscript: transcript, state: 'THINKING' }
              : t
          )
        );

        // Build conversation history for context from completed turns
        const memoryHistory = (options?.memoryTurns ?? [])
          .filter(t => t.state === 'DONE' && t.playerTranscript && t.npcText)
          .flatMap(t => [
            { role: 'user' as const, content: t.playerTranscript || '' },
            { role: 'assistant' as const, content: t.npcText || '' },
          ]);

        const conversationHistory = [
          ...memoryHistory,
          ...turnsRef.current
            .filter(t => t.state === 'DONE' && t.playerTranscript && t.npcText)
            .flatMap(t => [
              { role: 'user' as const, content: t.playerTranscript || '' },
              { role: 'assistant' as const, content: t.npcText || '' },
            ]),
        ];

        const ai = await generateNpcReply({
          encounter,
          turnIndex: turnId,
          playerText: transcript,
          conversationHistory,
          locationContext: options?.context,
        });

        if (sessionRef.current !== session) return;

        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId ? { ...t, npcText: ai.npcText, state: 'SPEAKING' } : t
          )
        );

        if (ai.tutorFeedback) {
          setTutorCards((prev) => [...prev, { turnId, text: ai.tutorFeedback! }]);
        }

        if (Platform.OS === 'web') {
          void mockSpeak(ai.npcText);
          setTurns((prev) =>
            prev.map((t) => (t.turnId === turnId ? { ...t, state: 'DONE' } : t))
          );
        } else {
          await mockSpeak(ai.npcText);

          if (sessionRef.current !== session) return;

          setTurns((prev) =>
            prev.map((t) => (t.turnId === turnId ? { ...t, state: 'DONE' } : t))
          );
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setTurns((prev) =>
          prev.map((t) =>
            t.turnId === turnId ? { ...t, state: 'ERROR', errorMessage: msg } : t
          )
        );
        throw new Error(msg);
      } finally {
        if (sessionRef.current === session) {
          processingRef.current = false;
          setIsProcessing(false);
        }
      }
    },
    [encounter, isLocked, nextTurnId, options?.context, options?.memoryTurns]
  );

  const reset = useCallback(() => {
    stopSpeaking();
    sessionRef.current += 1;
    processingRef.current = false;
    setIsProcessing(false);
    setTurns([]);
    setTutorCards([]);
    skipOpeningLineRef.current = false;
  }, []);

  const skipSpeaking = useCallback(() => {
    if (currentState !== 'SPEAKING') return;
    stopSpeaking();
    // Mark any speaking turn as DONE and unlock input immediately.
    setTurns((prev) => prev.map((t) => (t.state === 'SPEAKING' ? { ...t, state: 'DONE' } : t)));
    processingRef.current = false;
    setIsProcessing(false);
  }, [currentState]);

  const hydrate = useCallback((snapshot: { turns: TurnCard[]; tutorCards: TutorCard[] }) => {
    stopSpeaking();
    sessionRef.current += 1;
    processingRef.current = false;
    setIsProcessing(false);
    skipOpeningLineRef.current = false;
    // Normalize any in-flight states so reopening doesn't lock the mic forever.
    const normalizedTurns = snapshot.turns.map((t) => {
      if (t.state === 'DONE' || t.state === 'ERROR') return t;
      if (t.npcText) return { ...t, state: 'DONE' as const };
      return { ...t, state: 'ERROR' as const, errorMessage: t.errorMessage ?? 'Interrupted' };
    });
    setTurns(normalizedTurns);
    setTutorCards(snapshot.tutorCards);
    setIsReady(true);
  }, []);

  const setReady = useCallback((opts?: { skipOpeningLine?: boolean }) => {
    skipOpeningLineRef.current = !!opts?.skipOpeningLine;
    setIsReady(true);
  }, []);

  return {
    turns,
    tutorCards,
    isLocked,
    currentState,
    processPlayerAudio,
    reset,
    hydrate,
    setReady,
    skipSpeaking,
  };
}
