import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, Image, ScrollView, Platform, Modal, Linking, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import type { VisualProp } from '../types/ugc';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { usePttRecorder } from '../hooks/usePttRecorder';
import { useTurnConversation, type TutorCard } from '../hooks/useTurnConversation';
import type { TurnCard } from '../types/turn';
import { ClerkPortrait } from '../components/NpcPortrait';
import { resolveBundledImageSource } from '../utils/bundledImages';
import { clearConversation, loadConversation, saveConversation, type StoredTutorMessage, type SavedConversation } from '../storage/conversationStorage';
import { getActiveUserId } from '../storage/userProfileStorage';
import { loadStudySelections, upsertStudySelection } from '../storage/studySelectionStorage';
import { mockSpeak, stopSpeaking } from '../services/mock/mockTts';
import { getOpenAiProxyBaseUrl } from '../services/openai/proxyBaseUrl';
import type { EncounterLocationContext } from '../services/openai/chatgpt';
import { askTutor, formatTutorMessage } from '../services/openai/tutorChat';
import { mockSpeechToText } from '../services/mock/mockStt';

type Props = NativeStackScreenProps<RootStackParamList, 'Encounter'>;

// ===== PIXEL RULE (16x16) =====
const TILE = 16;
const SCALE = 2; // 필요하면 3~4
const PX = TILE * SCALE; // 32

// Verbose logs can cause noticeable jank (especially on web).
// Flip this to true only when actively debugging recording flow.
const VERBOSE_LOGS = false;
function debugLog(...args: any[]) {
  if (__DEV__ && VERBOSE_LOGS) {
    // eslint-disable-next-line no-console
    console.log(...args);
  }
}

export function EncounterScreen({ navigation, route }: Props) {
  const encounterId = (route.params as any)?.encounterId;
  const startModeParam = (route.params as any)?.startMode as 'npc' | 'player' | undefined;
  const locationContextParam = (route.params as any)?.locationContext as EncounterLocationContext | undefined;
  const conversationIdParam = (route.params as any)?.conversationId as string | undefined;
  const viewModeParam = ((route.params as any)?.viewMode as 'live' | 'history' | undefined) ?? 'live';
  const conversationNpcIdParam = (route.params as any)?.conversationNpcId as string | undefined;
  const resumeFromConversationIdParam = (route.params as any)?.resumeFromConversationId as string | undefined;
  const conversationNpcId = locationContextParam?.npcId;
  const { bundle, isLoading, error, encountersById } = useUgcLibrary();

  const encounter = useMemo(() => encountersById.get(encounterId), [encountersById, encounterId]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#4C6FFF" />
        <Text style={styles.muted}>Loading...</Text>
      </View>
    );
  }

  if (!bundle || error) {
    return (
      <View style={styles.center}>
        <Text style={styles.h1}>Failed to load</Text>
        <Text style={styles.muted}>{error ?? 'Unknown error'}</Text>
        <Pressable style={styles.btn} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  if (!encounter) {
    return (
      <View style={styles.center}>
        <Text style={styles.h1}>Encounter not found</Text>
        <Text style={styles.muted}>id: {encounterId}</Text>
        <Pressable style={styles.btn} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <EncounterScreenInner
      navigation={navigation}
      encounter={encounter}
      startMode={startModeParam}
      locationContext={locationContextParam}
      conversationNpcId={conversationNpcIdParam ?? conversationNpcId}
      initialConversationId={conversationIdParam}
      viewMode={viewModeParam}
        resumeFromConversationId={resumeFromConversationIdParam}
    />
  );
}

type TutorMessage = StoredTutorMessage;

function createConversationId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function parseSelectionMessageId(messageId: string): { encounterId?: string; conversationId?: string; bubbleKey?: string } {
  const parts = (messageId ?? '').split(':').filter(Boolean);
  if (parts.length >= 3) {
    return { encounterId: parts[0], conversationId: parts[1], bubbleKey: parts.slice(2).join(':') };
  }
  return {};
}

function EncounterScreenInner({ navigation, encounter, startMode, locationContext, conversationNpcId, initialConversationId, viewMode, resumeFromConversationId }: { navigation: Props['navigation']; encounter: any; startMode?: 'npc' | 'player'; locationContext?: EncounterLocationContext; conversationNpcId?: string; initialConversationId?: string; viewMode: 'live' | 'history'; resumeFromConversationId?: string }) {
  const recorder = usePttRecorder();
  const scrollRef = useRef<ScrollView | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isHistory = viewMode === 'history';
  const [conversationId, setConversationId] = useState<string>(() => initialConversationId ?? createConversationId());
  const isReadOnly = isHistory;
  
  const [hasHydrated, setHasHydrated] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [studyVisible, setStudyVisible] = useState(false);
  const [studySentence, setStudySentence] = useState('');
  const [studyQuery, setStudyQuery] = useState('');
  const [selectedTokensByBubble, setSelectedTokensByBubble] = useState<Record<string, string[]>>({});
  const [studyBubbleKey, setStudyBubbleKey] = useState('');
  const [meanings, setMeanings] = useState<Record<string, { dict: string; context: string; loading: boolean; error?: string | null }>>({});
  const [translations, setTranslations] = useState<Record<string, { text: string; loading: boolean; error?: string | null }>>({});
  const meaningRequestRef = React.useRef<Record<string, number>>({});
  const [startModeChosen, setStartModeChosen] = useState(false);
  const [pendingStartMode, setPendingStartMode] = useState<'npc' | 'player' | null>(null);
  const [prevConversation, setPrevConversation] = useState<{ turns: TurnCard[]; tutorCards: TutorCard[]; tutorMessages?: TutorMessage[]; turnTimestamps?: Record<number, number> } | null>(null);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [recordTarget, setRecordTarget] = useState<'npc' | 'tutor' | null>(null);
  const recordTargetRef = React.useRef<'npc' | 'tutor' | null>(null);
  const [tutorMessages, setTutorMessages] = useState<TutorMessage[]>([]);
  const [turnTimestamps, setTurnTimestamps] = useState<Record<number, number>>({});
  const [memoryTurns, setMemoryTurns] = useState<TurnCard[] | undefined>(undefined);

  const activeUserIdRef = useRef<string>('');
  useEffect(() => {
    void (async () => {
      try {
        activeUserIdRef.current = await getActiveUserId();
      } catch {
        // ignore
      }
    })();
  }, []);

  const lastSavedSnapshotKeyRef = useRef<string>('');

  const restoreSelectedTokens = useCallback(
    async (targetConversationId: string) => {
      try {
        const uid = activeUserIdRef.current || (await getActiveUserId());
        if (!activeUserIdRef.current) activeUserIdRef.current = uid;
        const all = await loadStudySelections(uid);
        const next: Record<string, string[]> = {};
        for (const s of all) {
          const parsed = parseSelectionMessageId(s.messageId);
          if (!parsed.bubbleKey) continue;
          const encounterOk = !parsed.encounterId || parsed.encounterId === encounter.id;
          const convoOk = !parsed.conversationId || parsed.conversationId === targetConversationId;
          if (!encounterOk || !convoOk) continue;
          next[parsed.bubbleKey] = Array.isArray(s.tokens) ? s.tokens : [];
        }
        setSelectedTokensByBubble(next);
      } catch {
        // ignore
      }
    },
    [encounter.id]
  );

  const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

  const convo = useTurnConversation(encounter, {
    context: locationContext,
    // When continuing from history, inject the previous thread as memory (but keep this session fresh).
    memoryTurns,
  });

  const normalizeLoadedConversation = useCallback((saved: SavedConversation) => {
    const turns: TurnCard[] = (saved.turns ?? []).slice();
    const tutorCards: TutorCard[] = (saved.tutorCards ?? []).slice();
    const turnTimestamps = (saved.turnTimestamps ?? {}) as Record<number, number>;

    // 1) Sort turns by turnId, then dedupe by turnId (keep the most complete one).
    turns.sort((a, b) => a.turnId - b.turnId);
    const byOldId = new Map<number, TurnCard>();
    for (const t of turns) {
      const prev = byOldId.get(t.turnId);
      if (!prev) {
        byOldId.set(t.turnId, t);
        continue;
      }
      const score = (x: TurnCard) =>
        (x.state === 'DONE' ? 10 : 0) +
        (x.npcText ? 4 : 0) +
        (x.playerTranscript ? 2 : 0) +
        (x.playerAudioUri ? 1 : 0);
      if (score(t) >= score(prev)) byOldId.set(t.turnId, t);
    }

    const uniqueOldIds = Array.from(byOldId.keys()).sort((a, b) => a - b);
    const idMap = new Map<number, number>();
    uniqueOldIds.forEach((oldId, idx) => idMap.set(oldId, idx));

    const normalizedTurns = uniqueOldIds.map((oldId) => {
      const t = byOldId.get(oldId)!;
      return { ...t, turnId: idMap.get(oldId)! };
    });

    // 2) Tutor cards: remap to new ids; if a card points to missing turn, keep it but clamp id.
    const normalizedTutorCards = tutorCards
      .map((c) => {
        const mapped = idMap.get(c.turnId);
        return { ...c, turnId: mapped ?? Math.max(0, Math.min(c.turnId, normalizedTurns.length - 1)) };
      })
      .sort((a, b) => a.turnId - b.turnId);

    // 3) Turn timestamps: remap keys
    const normalizedTurnTimestamps: Record<number, number> = {};
    for (const [k, v] of Object.entries(turnTimestamps) as Array<[string, number]>) {
      const oldId = Number(k);
      const mapped = idMap.get(oldId);
      if (mapped != null) normalizedTurnTimestamps[mapped] = v;
    }

    return {
      turns: normalizedTurns,
      tutorCards: normalizedTutorCards,
      tutorMessages: saved.tutorMessages ?? [],
      turnTimestamps: normalizedTurnTimestamps,
    };
  }, []);

  // Load saved conversation only when explicitly opening a session (history).
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!isHistory) {
        // Optional: continuing from a history session.
        // In this mode we CLONE the history thread into a new live session so the UI keeps the context,
        // while the old thread remains unchanged.
        if (resumeFromConversationId) {
          try {
            const saved = await loadConversation(encounter.id, conversationNpcId, resumeFromConversationId);
            if (mounted && saved) {
              const normalized = normalizeLoadedConversation(saved);
              // Hydrate previous turns into the new live session (so they don't "disappear").
              convo.hydrate({ turns: normalized.turns, tutorCards: normalized.tutorCards });
              setTutorMessages(normalized.tutorMessages ?? []);
              setTurnTimestamps(normalized.turnTimestamps ?? {});
              setPrevConversation(normalized);
              lastSavedSnapshotKeyRef.current = '';
              setMemoryTurns(undefined); // avoid double-injecting
              await restoreSelectedTokens(resumeFromConversationId);
              // Mark as ready but skip opening line since we already have turns.
              convo.setReady({ skipOpeningLine: true });
              setPendingStartMode(null);
              setStartModeChosen(true);
              setHasHydrated(true);
              return;
            }
          } catch {
            // ignore
          }
        }

        setMemoryTurns(undefined);
        // Normal entry: do NOT auto-resume any previous conversation.
        setPendingStartMode(startMode ?? null);
        setStartModeChosen(!!startMode);
        setHasHydrated(true);
        return;
      }

      if (!conversationId) {
        setLocalError('대화 ID가 없습니다.');
        setHasHydrated(true);
        return;
      }

      const saved = await loadConversation(encounter.id, conversationNpcId, conversationId);
      if (!mounted) return;
      if (saved) {
        const normalized = normalizeLoadedConversation(saved);
        setPrevConversation(normalized);
        convo.hydrate({ turns: normalized.turns, tutorCards: normalized.tutorCards });
        setTutorMessages(normalized.tutorMessages ?? []);
        setTurnTimestamps(normalized.turnTimestamps ?? {});
        await restoreSelectedTokens(conversationId);
        lastSavedSnapshotKeyRef.current = '';
        setPendingStartMode(null);
        setStartModeChosen(true);
        setHasHydrated(true);
      } else {
        setLocalError('저장된 대화를 찾지 못했습니다.');
        setStartModeChosen(true);
        setHasHydrated(true);
      }
    })().catch((err) => {
      console.error('Failed to load conversation:', err);
      if (mounted) {
        setPendingStartMode(isHistory ? null : (startMode ?? null));
        setStartModeChosen(isHistory ? true : !!startMode);
        setHasHydrated(true);
      }
    });
    return () => { mounted = false; };
  }, [conversationNpcId, encounter.id, startMode, convo.hydrate, normalizeLoadedConversation, isHistory, conversationId, resumeFromConversationId, restoreSelectedTokens]);

  const handleResumeFromHistory = useCallback(() => {
    if (!isHistory) return;
    const nextId = createConversationId();
    navigation.replace('Encounter', {
      encounterId: encounter.id,
      locationContext,
      viewMode: 'live',
      conversationId: nextId,
      conversationNpcId,
      resumeFromConversationId: conversationId,
    } as any);
  }, [conversationId, conversationNpcId, encounter.id, isHistory, locationContext, navigation]);

  const portraitSource = encounter.portraitImageUri ? resolveBundledImageSource(encounter.portraitImageUri) : null;
  const visualProps: VisualProp[] = encounter.visualProps ?? [];

  const timeline = useMemo(() => {
    const turnItems = convo.turns.map((turn) => ({ kind: 'turn' as const, ts: turnTimestamps[turn.turnId] ?? turn.turnId, turn }));
    const tutorItems = tutorMessages.map((msg) => ({ kind: 'tutor' as const, ts: msg.createdAt, msg }));
    return [...turnItems, ...tutorItems].sort((a, b) => a.ts - b.ts);
  }, [convo.turns, turnTimestamps, tutorMessages]);

  useEffect(() => {
    // 새 말풍선이 추가될 때 자동으로 하단으로 스크롤
    if (scrollRef.current) {
      scrollRef.current.scrollToEnd({ animated: true });
    }
  }, [timeline.length]);

  useEffect(() => {
    setTurnTimestamps((prev) => {
      const next = { ...prev };
      let changed = false;
      convo.turns.forEach((t) => {
        if (next[t.turnId] == null) {
          next[t.turnId] = Date.now();
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [convo.turns]);

  // Debounced save refs
  const pendingSaveSnapshotRef = useRef<{
    turns: typeof convo.turns;
    tutorCards: typeof convo.tutorCards;
    tutorMessages: typeof tutorMessages;
    turnTimestamps: typeof turnTimestamps;
  } | null>(null);
  const pendingSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist conversation (turns + tutor cards) and tutorMessages together for history.
  useEffect(() => {
    if (!hasHydrated) return;
    if (isReadOnly) return;
    const isEmpty = convo.turns.length === 0 && convo.tutorCards.length === 0 && tutorMessages.length === 0;
    if (isEmpty) return;

    // Avoid creating a saved thread when the user never actually spoke.
    const hasAnyPlayerText = convo.turns.some((t) => (t.playerTranscript ?? '').trim().length > 0);
    const hasMeaningful = hasAnyPlayerText || (tutorMessages?.length ?? 0) > 0 || convo.turns.length > 1;
    if (!hasMeaningful) return;

    const snapshot = {
      turns: convo.turns,
      tutorCards: convo.tutorCards,
      tutorMessages,
      turnTimestamps,
    };
    // Debounce writes: turn state changes can happen rapidly (RECORDED→UPLOADING→THINKING→SPEAKING→DONE)
    // and saving the full JSON every step can cause noticeable jank, especially on web.
    pendingSaveSnapshotRef.current = snapshot;
    if (pendingSaveTimerRef.current) {
      clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }

    pendingSaveTimerRef.current = setTimeout(() => {
      pendingSaveTimerRef.current = null;
      const s = pendingSaveSnapshotRef.current;
      if (!s) return;

      // Skip redundant writes, but DO save when content changes (not just length).
      const key = JSON.stringify({
        t: s.turns.map((x) => [x.turnId, x.state, x.playerTranscript ?? null, x.npcText ?? null]),
        c: s.tutorCards.map((x) => [x.turnId, x.text]),
        m: (s.tutorMessages ?? []).map((x) => [x.id, x.state, x.userText, x.tutorText ?? null, x.tutorEnglish ?? null, x.error ?? null]),
      });
      if (key === lastSavedSnapshotKeyRef.current) return;
      lastSavedSnapshotKeyRef.current = key;

      setPrevConversation(s);
      void (async () => {
        try {
          await saveConversation(encounter.id, s, conversationNpcId, conversationId);
        } catch (e) {
          console.error('Failed to save conversation:', e);
          setLocalError(e instanceof Error ? e.message : String(e));
        }
      })();
    }, 350);
  }, [convo.turns, convo.tutorCards, tutorMessages, turnTimestamps, hasHydrated, encounter.id, conversationNpcId, conversationId, isReadOnly]);

  useEffect(() => {
    return () => {
      if (pendingSaveTimerRef.current) {
        clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
    };
  }, []);

  const handleMicPress = async () => {
    if (isReadOnly) return;
    debugLog('[EncounterScreen] Mic pressed, recorder state:', recorder.state, 'convo locked:', convo.isLocked, 'target:', recordTargetRef.current);
    if (recorder.state === 'RECORDING') {
      if (recordTargetRef.current !== 'npc') {
        debugLog('[EncounterScreen] Ignoring stop because target is not npc');
        return;
      }
      try {
        debugLog('[EncounterScreen] Stopping recording (NPC)...');
        const audio = await recorder.stop();
        recordTargetRef.current = null;
        setRecordTarget(null);
        debugLog('[EncounterScreen] Recording stopped');
        setLocalError(null);
        debugLog('[EncounterScreen] Processing audio...');
        await convo.processPlayerAudio(audio);
        debugLog('[EncounterScreen] Audio processed successfully');
      } catch (e) {
        console.error('[EncounterScreen] Error during recording/processing:', e);
        setLocalError(e instanceof Error ? e.message : String(e));
        recordTargetRef.current = null;
        setRecordTarget(null);
      }
      return;
    }

    if (convo.isLocked) {
      debugLog('[EncounterScreen] Conversation locked, cannot start recording');
      return;
    }
    if (recorder.state === 'STOPPING' || recorder.state === 'REQUESTING_PERMISSION') return;

    setLocalError(null);
    try {
      recordTargetRef.current = 'npc';
      setRecordTarget('npc');
      debugLog('[EncounterScreen] Starting recording (NPC)...');
      await recorder.start();
      debugLog('[EncounterScreen] Recording started');
    } catch (e) {
      console.error('[EncounterScreen] Error starting recording:', e);
      setLocalError(e instanceof Error ? e.message : String(e));
      recordTargetRef.current = null;
      setRecordTarget(null);
    }
  };

  const handleTutorPress = async () => {
    if (isReadOnly) return;
    debugLog('[EncounterScreen] Tutor pressed, recorder state:', recorder.state, 'target:', recordTargetRef.current);
    if (recorder.state === 'RECORDING') {
      if (recordTargetRef.current !== 'tutor') {
        debugLog('[EncounterScreen] Ignoring stop because target is not tutor');
        return;
      }
      try {
        debugLog('[EncounterScreen] Stopping recording (Tutor)...');
        const audio = await recorder.stop();
        recordTargetRef.current = null;
        setRecordTarget(null);
        debugLog('[EncounterScreen] Recording stopped');
        setLocalError(null);
        await processTutorAudio(audio);
        debugLog('[EncounterScreen] Tutor audio processed successfully');
      } catch (e) {
        console.error('[EncounterScreen] Error during tutor recording/processing:', e);
        setLocalError(e instanceof Error ? e.message : String(e));
        recordTargetRef.current = null;
        setRecordTarget(null);
      }
      return;
    }

    if (recorder.state === 'STOPPING' || recorder.state === 'REQUESTING_PERMISSION') return;

    setLocalError(null);
    try {
      recordTargetRef.current = 'tutor';
      setRecordTarget('tutor');
      debugLog('[EncounterScreen] Starting recording (Tutor)...');
      await recorder.start();
      debugLog('[EncounterScreen] Recording started');
    } catch (e) {
      console.error('[EncounterScreen] Error starting tutor recording:', e);
      setLocalError(e instanceof Error ? e.message : String(e));
      recordTargetRef.current = null;
      setRecordTarget(null);
    }
  };

  const stopAllPlayback = useCallback(() => {
    stopSpeaking();
    if (Platform.OS === 'web') {
      if (audioRef.current) {
        try {
          audioRef.current.pause();
          audioRef.current.currentTime = 0;
        } catch {
          // ignore
        }
      }
      audioRef.current = null;
    }
  }, []);

  const playAudioOrSpeak = async (audioUri?: string | null, fallbackText?: string | null) => {
    stopAllPlayback();
    if (audioUri) {
      if (Platform.OS === 'web') {
        try {
          const audio = new Audio(audioUri);
          audioRef.current = audio;
          audio.onended = () => {
            audioRef.current = null;
          };
          audio.onerror = () => {
            audioRef.current = null;
          };
          await audio.play();
          return;
        } catch (err) {
          console.warn('Failed to play audio, fallback to text:', err);
        }
      }
      // Native 또는 웹 실패 시 텍스트 읽기
    }
    if (fallbackText) {
      await mockSpeak(fallbackText);
    }
  };

  const handleReplayPlayerAudio = async (turnId: number) => {
    const turn = convo.turns.find((t) => t.turnId === turnId);
    if (!turn) return;
    debugLog('[EncounterScreen] Replay player audio for turn:', turnId);
    await playAudioOrSpeak(turn.playerAudioUri, turn.playerTranscript ?? undefined);
  };

  const handleReplayNpcAudio = async (turnId: number) => {
    const turn = convo.turns.find((t) => t.turnId === turnId);
    if (!turn) return;
    debugLog('[EncounterScreen] Replay NPC audio for turn:', turnId);
    await playAudioOrSpeak(turn.npcAudioUri, turn.npcText ?? undefined);
  };

  const beginNpcFirst = useCallback(() => {
    convo.reset();
    convo.setReady();
    setStartModeChosen(true);
    setHasHydrated(true);
    setTutorMessages([]);
    setTurnTimestamps({});
    lastSavedSnapshotKeyRef.current = '';
  }, [convo]);

  const beginPlayerFirst = useCallback(async () => {
    setLocalError(null);
    convo.reset();
    convo.setReady({ skipOpeningLine: true });
    setStartModeChosen(true);
    setHasHydrated(true);
    setTutorMessages([]);
    setTurnTimestamps({});
    lastSavedSnapshotKeyRef.current = '';
  }, [convo, handleMicPress]);

  const handleClearConversation = useCallback(async () => {
    try {
      await clearConversation(encounter.id, conversationNpcId, conversationId);
      convo.reset();
      setPrevConversation(null);
      setTutorMessages([]);
      setTurnTimestamps({});
      lastSavedSnapshotKeyRef.current = '';
      setHistoryVisible(false);
      setStartModeChosen(false);
      setPendingStartMode(null);
      setHasHydrated(true);
      setLocalError(null);

      if (!isHistory) {
        // Start a new session after clearing.
        const nextId = createConversationId();
        setConversationId(nextId);
      }
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  }, [convo, encounter.id, conversationNpcId, conversationId, isHistory]);

  const handleLoadPrevConversation = useCallback(() => {
    if (!prevConversation) return;
    convo.hydrate({ turns: prevConversation.turns, tutorCards: prevConversation.tutorCards });
    setTutorMessages(prevConversation.tutorMessages ?? []);
    const ts = prevConversation.turnTimestamps && Object.keys(prevConversation.turnTimestamps).length > 0
      ? prevConversation.turnTimestamps
      : (() => {
          const now = Date.now();
          const map: Record<number, number> = {};
          prevConversation.turns.forEach((t, idx) => {
            map[t.turnId] = now + idx;
          });
          return map;
        })();
    setTurnTimestamps(ts);
    lastSavedSnapshotKeyRef.current = '';
    setHistoryVisible(false);
    setStartModeChosen(true);
    setPendingStartMode(null);
  }, [convo, prevConversation]);

  const renderHistoryModal = () => {
    if (!prevConversation) return null;
    return (
      <Modal visible={historyVisible} transparent animationType="fade" onRequestClose={() => setHistoryVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>이전 대화</Text>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.historyContent}>
              {prevConversation.turns.map((turn) => (
                <View key={`hist-${turn.turnId}`} style={styles.historyBlock}>
                  {turn.playerTranscript && (
                    <View style={styles.historyBubblePlayer}>
                      <Text style={styles.historyLabel}>You</Text>
                      <Text style={styles.historyText}>{turn.playerTranscript}</Text>
                    </View>
                  )}
                  {turn.npcText && (
                    <View style={styles.historyBubbleNpc}>
                      <Text style={styles.historyLabel}>{encounter.npcName}</Text>
                      <Text style={styles.historyText}>{turn.npcText}</Text>
                    </View>
                  )}
                </View>
              ))}
              {prevConversation.turns.length === 0 && (
                <Text style={styles.muted}>저장된 대화가 없습니다.</Text>
              )}
            </ScrollView>
            <View style={styles.modalButtonsRow}>
              <Pressable style={[styles.modalBtn, styles.modalBtnGhost]} onPress={() => setHistoryVisible(false)}>
                <Text style={styles.modalBtnGhostText}>닫기</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, styles.modalBtnGhost]}
                onPress={handleClearConversation}
              >
                <Text style={[styles.modalBtnGhostText, { color: '#ff6b6b' }]}>초기화</Text>
              </Pressable>
              <Pressable
                style={styles.modalBtn}
                onPress={handleLoadPrevConversation}
              >
                <Text style={styles.modalBtnText}>불러오기</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  useEffect(() => {
    if (!hasHydrated) return;
    if (!pendingStartMode) return;
    if (pendingStartMode === 'player') {
      void beginPlayerFirst();
    } else {
      beginNpcFirst();
    }
    setPendingStartMode(null);
  }, [beginNpcFirst, beginPlayerFirst, hasHydrated, pendingStartMode]);

  const openStudyModal = (text: string, initialToken?: string, bubbleKey = '') => {
    setStudyBubbleKey(bubbleKey);
    setStudySentence(text);
    setStudyQuery(initialToken ?? (studyQuery || text));
    setSelectedTokensByBubble((prev) => {
      const current = prev[bubbleKey] ?? [];
      const next = initialToken && !current.includes(initialToken) ? [...current, initialToken] : current;
      if (initialToken && !meanings[initialToken]?.dict && !meanings[initialToken]?.context) {
        void fetchMeaning(initialToken, text);
      }
      return { ...prev, [bubbleKey]: next };
    });
    setStudyVisible(true);
  };

  const handleStudyNpcText = (turnId: number, text: string, bubbleKey = '') => {
    debugLog('[EncounterScreen] Study text (turn', turnId, '):', text);
    openStudyModal(text, undefined, bubbleKey);
  };

  const closeStudyModal = () => setStudyVisible(false);

  const handleClearSelectedTokens = useCallback(() => {
    const bubbleKey = studyBubbleKey;
    const current = selectedTokensByBubble[bubbleKey] ?? [];
    if (current.length === 0) return;

    // React Native Web's Alert can be inconsistent with multi-button dialogs.
    // Use a simple confirm fallback on web.
    if (Platform.OS === 'web') {
      const ok = (globalThis as any)?.confirm
        ? (globalThis as any).confirm('선택 단어를 모두 지울까요?\n\n지우면 이 문장에서 선택한 단어들이 모두 사라집니다.')
        : true;
      if (!ok) return;
      setSelectedTokensByBubble((prev) => ({ ...prev, [bubbleKey]: [] }));
      setStudyQuery(studySentence);
      return;
    }

    Alert.alert(
      '선택 단어를 모두 지울까요?',
      '지우면 이 문장에서 선택한 단어들이 모두 사라집니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '지우기',
          style: 'destructive',
          onPress: () => {
            setSelectedTokensByBubble((prev) => ({ ...prev, [bubbleKey]: [] }));
            // Keep the sentence, but avoid being stuck on an old token.
            setStudyQuery(studySentence);
          },
        },
      ]
    );
  }, [selectedTokensByBubble, studyBubbleKey, studySentence]);

  const handleSearchVocabulary = () => {
    const fallback = studyQuery || studySentence;
    const selectedTokens = selectedTokensByBubble[studyBubbleKey] ?? [];
    const query = (selectedTokens[selectedTokens.length - 1] || fallback || '').trim();
    if (!query) return;
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    Linking.openURL(url).catch((err) => console.warn('Failed to open search', err));
  };

  const translateText = async (key: string, text: string) => {
    if (!text) return;
    setTranslations((prev) => ({ ...prev, [key]: { text: prev[key]?.text ?? '', loading: true, error: null } }));
    try {
      const url =
        Platform.OS === 'web'
          ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
          : 'https://api.openai.com/v1/chat/completions';

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (Platform.OS !== 'web') {
        if (!OPENAI_API_KEY) throw new Error('OpenAI API key missing');
        headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
      }

      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: '주어진 영어 문장을 자연스럽고 간결하게 한국어로 번역하세요. 설명 없이 번역만 출력.' },
            { role: 'user', content: text },
          ],
          max_tokens: 120,
          temperature: 0.2,
        }),
      });

      const raw = await resp.text();
      if (!resp.ok) throw new Error(`Translate API ${resp.status}: ${raw.slice(0, 400)}`);
      const data = raw ? JSON.parse(raw) : {};
      const content = data.choices?.[0]?.message?.content?.trim() || '';
      setTranslations((prev) => ({ ...prev, [key]: { text: content, loading: false, error: null } }));
    } catch (err) {
      setTranslations((prev) => ({
        ...prev,
        [key]: {
          text: prev[key]?.text ?? '',
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  };

  const fetchMeaning = async (token: string, sentence: string) => {
    if (!token) return;
    const nextId = (meaningRequestRef.current[token] ?? 0) + 1;
    meaningRequestRef.current[token] = nextId;
    setMeanings((prev) => ({
      ...prev,
      [token]: { dict: '', context: '', loading: true, error: null },
    }));

    const system = 'You are a concise bilingual dictionary for Korean learners. Always answer in Korean. Format exactly as:\nDICT: <짧은 사전적 의미>\nCONTEXT: <문맥 기반 의미/뉘앙스>'; 
    const user = `단어: ${token}\n문장: ${sentence}`;

    try {
      const url =
        Platform.OS === 'web'
          ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
          : 'https://api.openai.com/v1/chat/completions';

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (Platform.OS !== 'web') {
        if (!OPENAI_API_KEY) throw new Error('OpenAI API key missing');
        headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
      }

      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          max_tokens: 120,
          temperature: 0.2,
        }),
      });

      const raw = await resp.text();
      if (!resp.ok) throw new Error(`Meaning API ${resp.status}: ${raw.slice(0, 400)}`);
      const data = raw ? JSON.parse(raw) : {};
      const content = data.choices?.[0]?.message?.content?.trim() || '';

      const dict = (content.match(/DICT:\s*(.*)/i)?.[1] || '').trim();
      const context = (content.match(/CONTEXT:\s*(.*)/i)?.[1] || '').trim();

      if (meaningRequestRef.current[token] === nextId) {
        setMeanings((prev) => ({
          ...prev,
          [token]: { dict: dict || content, context: context || '', loading: false, error: null },
        }));
      }
    } catch (err) {
      if (meaningRequestRef.current[token] === nextId) {
        setMeanings((prev) => ({
          ...prev,
          [token]: {
            dict: '',
            context: '',
            loading: false,
            error: err instanceof Error ? err.message : String(err),
          },
        }));
      }
    }
  };

  const isRecording = recorder.state === 'RECORDING';
  const isRecordingNpc = isRecording && recordTarget === 'npc';
  const isRecordingTutor = isRecording && recordTarget === 'tutor';

  const micDisabled =
    isReadOnly ||
    recorder.state === 'STOPPING' ||
    recorder.state === 'REQUESTING_PERMISSION' ||
    (recorder.state !== 'RECORDING' && convo.isLocked) ||
    isRecordingTutor;

  const tutorDisabled =
    isReadOnly ||
    recorder.state === 'STOPPING' ||
    recorder.state === 'REQUESTING_PERMISSION' ||
    isRecordingNpc;

  const processTutorAudio = useCallback(async (audio: { uri: string; sttKey?: string }) => {
    const id = Date.now();
    try {
      const transcript = await mockSpeechToText(audio.sttKey ?? audio.uri, { language: 'ko' });
      setTutorMessages((prev) => [...prev, { id, userText: transcript, state: 'THINKING', createdAt: Date.now() }]);

      const tutorConversation = [...convo.turns]
        .filter((t) => t.playerTranscript || t.npcText)
        .slice(-8)
        .flatMap((t) => {
          const entries: Array<{ role: 'user' | 'assistant'; content: string }> = [];
          if (t.playerTranscript) entries.push({ role: 'user', content: t.playerTranscript });
          if (t.npcText) entries.push({ role: 'assistant', content: t.npcText });
          return entries;
        });

      const reply = await askTutor({
        clerkConversation: tutorConversation,
        questionKorean: transcript,
        encounter,
        locationContext,
      });

      const formatted = formatTutorMessage(reply);

      setTutorMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, tutorText: formatted.formatted, tutorEnglish: formatted.englishLine, state: 'DONE' }
            : m
        )
      );
      if (formatted.englishLine) {
        void mockSpeak(formatted.englishLine);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTutorMessages((prev) => prev.map((m) => (m.id === id ? { ...m, state: 'ERROR', error: msg } : m)));
      setLocalError(msg);
    }
  }, [convo.turns, encounter, locationContext]);

  // Web hotkeys: Space -> NPC mic, Backquote (`) -> Tutor mic
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        if (micDisabled) return;
        e.preventDefault();
        void handleMicPress();
        return;
      }
      if (e.code === 'Backquote' || e.key === '`') {
        if (tutorDisabled) return;
        e.preventDefault();
        void handleTutorPress();
      }
    };
    window.addEventListener('keydown', onKey, { passive: false });
    return () => window.removeEventListener('keydown', onKey);
  }, [handleMicPress, handleTutorPress, micDisabled, tutorDisabled]);

  const showStartChoice = !startModeChosen && convo.turns.length === 0;

  const getBubbleText = useCallback(
    (bubbleKey: string): string => {
      if (!bubbleKey) return '';
      if (bubbleKey.startsWith('p-')) {
        const id = Number(bubbleKey.slice(2));
        const t = convo.turns.find((x) => x.turnId === id);
        return (t?.playerTranscript ?? '').trim();
      }
      if (bubbleKey.startsWith('n-')) {
        const id = Number(bubbleKey.slice(2));
        const t = convo.turns.find((x) => x.turnId === id);
        return (t?.npcText ?? '').trim();
      }
      if (bubbleKey.startsWith('tutor-user-')) {
        const id = Number(bubbleKey.replace('tutor-user-', ''));
        const m = tutorMessages.find((x) => x.id === id);
        return (m?.userText ?? '').trim();
      }
      if (bubbleKey.startsWith('tutor-')) {
        const id = Number(bubbleKey.replace('tutor-', ''));
        const m = tutorMessages.find((x) => x.id === id);
        return (m?.tutorText ?? '').trim();
      }
      return '';
    },
    [convo.turns, tutorMessages]
  );

  const getBubbleLabel = useCallback(
    (bubbleKey: string): string => {
      if (bubbleKey.startsWith('p-')) return 'You';
      if (bubbleKey.startsWith('n-')) return encounter.npcName || 'NPC';
      if (bubbleKey.startsWith('tutor-user-')) return 'You → 튜터';
      if (bubbleKey.startsWith('tutor-')) return 'Tutor';
      return 'Message';
    },
    [encounter.npcName]
  );

  const getBubbleTs = useCallback(
    (bubbleKey: string): number => {
      if (bubbleKey.startsWith('p-') || bubbleKey.startsWith('n-')) {
        const id = Number(bubbleKey.slice(2));
        return turnTimestamps[id] ?? 0;
      }
      if (bubbleKey.startsWith('tutor-user-') || bubbleKey.startsWith('tutor-')) {
        const id = Number(bubbleKey.replace('tutor-user-', '').replace('tutor-', ''));
        return tutorMessages.find((x) => x.id === id)?.createdAt ?? 0;
      }
      return 0;
    },
    [turnTimestamps, tutorMessages]
  );

  const selectedBubbleGroups = useMemo(() => {
    const entries = Object.entries(selectedTokensByBubble)
      .map(([bubbleKey, tokens]) => ({ bubbleKey, tokens: tokens ?? [] }))
      .filter((x) => x.tokens.length > 0)
      .map((x) => ({
        ...x,
        label: getBubbleLabel(x.bubbleKey),
        text: getBubbleText(x.bubbleKey),
        ts: getBubbleTs(x.bubbleKey),
      }))
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return entries;
  }, [getBubbleLabel, getBubbleText, getBubbleTs, selectedTokensByBubble]);

  const renderTokenRow = (text: string, bubbleKey: string, createdAt?: number) => {
    const isPlayer = bubbleKey.startsWith('p-');
    return (
    <View style={styles.tokenWrap}>
      {text
        .split(/\s+/)
        .map((raw) => raw.trim())
        .filter(Boolean)
        .map((token, idx) => (
          <Pressable
            key={`${token}-${idx}`}
            style={[
              styles.tokenBtn,
              styles.tokenBtnBubble,
              (selectedTokensByBubble[bubbleKey] ?? []).includes(token) && (isPlayer ? styles.tokenBtnActivePlayer : styles.tokenBtnActiveNpc),
            ]}
            onPress={() => {
              setStudySentence(text);
              setStudyQuery(token);
              setStudyBubbleKey(bubbleKey);
              setSelectedTokensByBubble((prev) => {
                const current = prev[bubbleKey] ?? [];
                const exists = current.includes(token);
                const next = exists ? current.filter((t) => t !== token) : [...current, token];
                if (!exists && !meanings[token]?.dict && !meanings[token]?.context) {
                  void fetchMeaning(token, text);
                }

                // Persist to Study screen (selected word collection)
                void (async () => {
                  try {
                    const uid = activeUserIdRef.current || (await getActiveUserId());
                    if (!activeUserIdRef.current) activeUserIdRef.current = uid;
                    const ts = typeof createdAt === 'number' ? createdAt : Date.now();
                    await upsertStudySelection(uid, {
                      messageId: `${encounter.id}:${conversationId}:${bubbleKey}`,
                      messageCreatedAt: ts,
                      sourceText: text,
                      tokens: next,
                      encounterId: encounter.id,
                      encounterTitle: encounter.title,
                    });
                  } catch {
                    // ignore persist errors
                  }
                })();
                return { ...prev, [bubbleKey]: next };
              });
            }}
          >
            <Text style={styles.tokenBtnText}>{token}</Text>
          </Pressable>
        ))}
    </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <Text style={styles.title}>{encounter.npcName}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.body}>
        {/* Top row: visual props (left) + portrait (right) */}
        <View style={[styles.topRow, visualProps.length === 0 && styles.topRowCentered]}>
          {visualProps.length > 0 && (
            <ScrollView style={styles.propsColumn} showsVerticalScrollIndicator={false} nestedScrollEnabled>
              {visualProps.map((prop, idx) => {
                if (prop.type === 'MENU') return (
                  <View key={`vp-${idx}`} style={styles.vpCard}>
                    <Text style={styles.vpType}>MENU</Text>
                    <Text style={styles.vpTitle}>{prop.title}</Text>
                    {prop.lines.map((ln, i) => <Text key={i} style={styles.vpLine}>• {ln}</Text>)}
                  </View>
                );
                if (prop.type === 'DOCUMENT') return (
                  <View key={`vp-${idx}`} style={styles.vpCard}>
                    <Text style={styles.vpType}>DOCUMENT</Text>
                    <Text style={styles.vpTitle}>{prop.title}</Text>
                    <Text style={styles.vpBody}>{prop.body}</Text>
                  </View>
                );
                const imgSrc = resolveBundledImageSource(prop.imageUri);
                return (
                  <View key={`vp-${idx}`} style={styles.vpCard}>
                    <Text style={styles.vpType}>IMAGE</Text>
                    {!!prop.title && <Text style={styles.vpTitle}>{prop.title}</Text>}
                    {imgSrc ? <Image source={imgSrc} style={styles.vpImage} resizeMode="contain" /> : <Text style={styles.vpBody}>이미지 없음</Text>}
                  </View>
                );
              })}
            </ScrollView>
          )}
          <View style={[styles.portraitColumn, visualProps.length === 0 && styles.portraitColumnFull]}>
            <View style={styles.portraitContainer}>
              {portraitSource ? (
                <Image source={portraitSource} style={styles.portraitImage} resizeMode="contain" />
              ) : (
                <ClerkPortrait pixelSize={64} />
              )}
            </View>
            <Text style={styles.npcName}>{encounter.npcName}</Text>
          </View>
        </View>
        <Text style={styles.encounterTitle}>{encounter.title}</Text>

        {/* 대화 히스토리 */}
        <ScrollView
          ref={scrollRef}
          style={styles.conversationScroll}
          contentContainerStyle={styles.conversationContent}
          onContentSizeChange={() => {
            scrollRef.current?.scrollToEnd({ animated: true });
          }}
        >
          {timeline.map((item) => {
            if (item.kind === 'turn') {
              const turn = item.turn;
              return (
                <View key={`turn-${turn.turnId}`} style={styles.turnBlock}>
                  {turn.playerTranscript && (
                    <View style={styles.playerBubbleWrapper}>
                      <View style={styles.playerBubble}>
                        <View style={styles.bubbleHeader}>
                          <Text style={styles.playerLabel}>You:</Text>
                          <View style={styles.buttonGroup}>
                            {turn.playerAudioUri && (
                              <Pressable 
                                style={styles.smallBtnPlayer}
                                onPress={() => handleReplayPlayerAudio(turn.turnId)}
                              >
                                <Text style={styles.smallBtnText}>↻</Text>
                              </Pressable>
                            )}
                            <Pressable 
                              style={styles.smallBtnPlayer}
                              onPress={() => translateText(`p-${turn.turnId}`, turn.playerTranscript!)}
                            >
                              <Text style={styles.smallBtnText}>한</Text>
                            </Pressable>
                            <Pressable 
                              style={styles.smallBtnPlayer}
                              onPress={() => handleStudyNpcText(turn.turnId, turn.playerTranscript!, `p-${turn.turnId}`)}
                            >
                              <Text style={styles.smallBtnText}>📝</Text>
                            </Pressable>
                          </View>
                        </View>
                        {renderTokenRow(turn.playerTranscript, `p-${turn.turnId}`, turnTimestamps[turn.turnId])}
                        {translations[`p-${turn.turnId}`]?.text ? (
                          <Text style={styles.translateText}>
                            번역: {translations[`p-${turn.turnId}`].text}
                          </Text>
                        ) : translations[`p-${turn.turnId}`]?.loading ? (
                          <Text style={styles.translateText}>번역 중...</Text>
                        ) : translations[`p-${turn.turnId}`]?.error ? (
                          <Text style={styles.translateError}>번역 실패: {translations[`p-${turn.turnId}`].error}</Text>
                        ) : null}
                      </View>
                    </View>
                  )}

                  {turn.npcText && (
                    <View style={styles.npcBubbleWrapper}>
                      <View style={styles.npcBubble}>
                        <View style={styles.bubbleHeader}>
                          <Text style={styles.npcLabel}>{encounter.npcName}:</Text>
                          <View style={styles.buttonGroup}>
                            <Pressable 
                              style={styles.smallBtnNpc}
                              onPress={() => handleReplayNpcAudio(turn.turnId)}
                            >
                              <Text style={styles.smallBtnText}>↻</Text>
                            </Pressable>
                            <Pressable 
                              style={styles.smallBtnNpc}
                              onPress={() => translateText(`n-${turn.turnId}`, turn.npcText!)}
                            >
                              <Text style={styles.smallBtnText}>한</Text>
                            </Pressable>
                            <Pressable 
                              style={styles.smallBtnNpc}
                              onPress={() => handleStudyNpcText(turn.turnId, turn.npcText!, `n-${turn.turnId}`)}
                            >
                              <Text style={styles.smallBtnText}>📝</Text>
                            </Pressable>
                          </View>
                        </View>
                        {renderTokenRow(turn.npcText, `n-${turn.turnId}`, turnTimestamps[turn.turnId])}
                        {translations[`n-${turn.turnId}`]?.text ? (
                          <Text style={styles.translateText}>
                            번역: {translations[`n-${turn.turnId}`].text}
                          </Text>
                        ) : translations[`n-${turn.turnId}`]?.loading ? (
                          <Text style={styles.translateText}>번역 중...</Text>
                        ) : translations[`n-${turn.turnId}`]?.error ? (
                          <Text style={styles.translateError}>번역 실패: {translations[`n-${turn.turnId}`].error}</Text>
                        ) : null}
                      </View>
                    </View>
                  )}

                  {(turn.state === 'UPLOADING' || turn.state === 'THINKING') && (
                    <View style={styles.loadingBubble}>
                      <ActivityIndicator size="small" color="#4C6FFF" />
                      <Text style={styles.loadingText}>
                        {turn.state === 'UPLOADING' ? 'Transcribing...' : 'Thinking...'}
                      </Text>
                    </View>
                  )}
                </View>
              );
            }

            const msg = item.msg;
            return (
              <View key={`tutor-${msg.id}`} style={styles.turnBlock}>
                <View style={styles.playerBubbleWrapper}>
                  <View style={[styles.playerBubble, styles.tutorUserBubble]}>
                    <View style={styles.bubbleHeader}>
                      <Text style={[styles.playerLabel, styles.tutorUserLabel]}>You → 튜터</Text>
                      <View style={styles.buttonGroup}>
                        <Pressable
                          style={styles.smallBtnTutor}
                          onPress={() => {
                            stopAllPlayback();
                            void mockSpeak(msg.userText);
                          }}
                        >
                          <Text style={styles.smallBtnText}>↻</Text>
                        </Pressable>
                        <Pressable
                          style={styles.smallBtnTutor}
                          onPress={() => translateText(`tutor-user-${msg.id}`, msg.userText)}
                        >
                          <Text style={styles.smallBtnText}>한</Text>
                        </Pressable>
                        <Pressable
                          style={styles.smallBtnTutor}
                          onPress={() => handleStudyNpcText(msg.id, msg.userText, `tutor-user-${msg.id}`)}
                        >
                          <Text style={styles.smallBtnText}>📝</Text>
                        </Pressable>
                      </View>
                    </View>
                    {renderTokenRow(msg.userText, `tutor-user-${msg.id}`, msg.createdAt)}
                    {translations[`tutor-user-${msg.id}`]?.text ? (
                      <Text style={styles.translateText}>
                        번역: {translations[`tutor-user-${msg.id}`].text}
                      </Text>
                    ) : translations[`tutor-user-${msg.id}`]?.loading ? (
                      <Text style={styles.translateText}>번역 중...</Text>
                    ) : translations[`tutor-user-${msg.id}`]?.error ? (
                      <Text style={styles.translateError}>번역 실패: {translations[`tutor-user-${msg.id}`].error}</Text>
                    ) : null}
                    <Text style={[styles.playerText, styles.tutorUserText]}>{msg.userText}</Text>
                  </View>
                </View>
                {msg.state === 'THINKING' && (
                  <View style={styles.loadingBubble}>
                    <ActivityIndicator size="small" color="#4C6FFF" />
                    <Text style={styles.loadingText}>튜터가 생각 중...</Text>
                  </View>
                )}
                {msg.state === 'ERROR' && (
                  <Text style={styles.errorText}>튜터 오류: {msg.error}</Text>
                )}
                  {msg.tutorText && (
                    <View style={styles.tutorBubbleWrapper}>
                      <View style={styles.tutorBubble}>
                        <View style={styles.bubbleHeader}>
                          <Text style={styles.tutorLabel}>Tutor:</Text>
                          <View style={styles.buttonGroup}>
                            <Pressable 
                              style={styles.smallBtnTutor}
                              onPress={() => {
                                stopAllPlayback();
                                if (msg.tutorEnglish) {
                                  void mockSpeak(msg.tutorEnglish);
                                }
                              }}
                            >
                              <Text style={styles.smallBtnText}>↻</Text>
                            </Pressable>
                            <Pressable 
                              style={styles.smallBtnTutor}
                              onPress={() => translateText(`tutor-${msg.id}`, msg.tutorText!)}
                            >
                              <Text style={styles.smallBtnText}>한</Text>
                            </Pressable>
                            <Pressable 
                              style={styles.smallBtnTutor}
                              onPress={() => handleStudyNpcText(msg.id, msg.tutorText!, `tutor-${msg.id}`)}
                            >
                              <Text style={styles.smallBtnText}>📝</Text>
                            </Pressable>
                          </View>
                        </View>
                        {renderTokenRow(msg.tutorText, `tutor-${msg.id}`, msg.createdAt)}
                        {translations[`tutor-${msg.id}`]?.text ? (
                          <Text style={styles.translateText}>
                            번역: {translations[`tutor-${msg.id}`].text}
                          </Text>
                        ) : translations[`tutor-${msg.id}`]?.loading ? (
                          <Text style={styles.translateText}>번역 중...</Text>
                        ) : translations[`tutor-${msg.id}`]?.error ? (
                          <Text style={styles.translateError}>번역 실패: {translations[`tutor-${msg.id}`].error}</Text>
                        ) : null}
                      </View>
                    </View>
                  )}
              </View>
            );
          })}
        </ScrollView>

        {/* 에러 표시 */}
        {(localError || recorder.error) && (
          <Text style={styles.errorText}>{localError || recorder.error}</Text>
        )}
      </View>

      <Modal visible={studyVisible} transparent animationType="fade" onRequestClose={closeStudyModal}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>노트</Text>
                <Pressable
                  style={[styles.modalMiniBtn, (selectedTokensByBubble[studyBubbleKey] ?? []).length === 0 && styles.modalMiniBtnDisabled]}
                  onPress={handleClearSelectedTokens}
                  disabled={(selectedTokensByBubble[studyBubbleKey] ?? []).length === 0}
                >
                  <Text style={[styles.modalMiniBtnText, { color: (selectedTokensByBubble[studyBubbleKey] ?? []).length === 0 ? '#6f7aa0' : '#ff6b6b' }]}>클리어</Text>
                </Pressable>
              </View>

              {selectedBubbleGroups.length > 0 && (
                <>
                  <Text style={styles.modalLabel}>이 대화에서 선택한 단어</Text>
                  <View style={{ gap: 10 }}>
                    {selectedBubbleGroups.map((g) => {
                      const isActive = g.bubbleKey === studyBubbleKey;
                      const snippet = g.text.length > 90 ? `${g.text.slice(0, 90)}…` : g.text;
                      return (
                        <Pressable
                          key={`sel-${g.bubbleKey}`}
                          style={[styles.modalSelectionGroup, isActive && styles.modalSelectionGroupActive]}
                          onPress={() => {
                            const text = getBubbleText(g.bubbleKey);
                            if (text) setStudySentence(text);
                            setStudyBubbleKey(g.bubbleKey);
                            setStudyQuery('');
                          }}
                        >
                          <Text style={styles.modalSelectionTitle}>{g.label}{isActive ? ' (현재)' : ''}</Text>
                          {!!snippet && <Text style={styles.modalSelectionSnippet}>{snippet}</Text>}
                          <View style={styles.selectionTokensInline}>
                            {g.tokens.map((tok, i) => (
                              <Pressable
                                key={`${g.bubbleKey}-sel-${tok}-${i}`}
                                style={styles.selectionTokenInline}
                                onPress={() => {
                                  const text = getBubbleText(g.bubbleKey);
                                  setStudyBubbleKey(g.bubbleKey);
                                  if (text) setStudySentence(text);
                                  setStudyQuery(tok);
                                  if (text && !meanings[tok]?.dict && !meanings[tok]?.context) {
                                    void fetchMeaning(tok, text);
                                  }
                                }}
                              >
                                <Text style={styles.selectionTokenInlineText}>{tok}</Text>
                              </Pressable>
                            ))}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              <Text style={styles.modalLabel}>선택된 문장</Text>
              <Text style={styles.modalSnippet}>{studySentence}</Text>
              {studySentence.trim().length > 0 && (
                <>
                  <Text style={styles.modalLabel}>단어 토큰</Text>
                  <View style={styles.tokenWrap}>
                    {studySentence
                      .split(/\s+/)
                      .map((raw) => raw.trim())
                      .filter(Boolean)
                      .map((token, idx) => (
                        <Pressable
                          key={`${token}-${idx}`}
                          style={[
                            styles.tokenBtn,
                            (selectedTokensByBubble[studyBubbleKey] ?? []).includes(token) && styles.tokenBtnActive,
                          ]}
                          onPress={() => {
                            setStudyQuery(token);
                            setSelectedTokensByBubble((prev) => {
                              const current = prev[studyBubbleKey] ?? [];
                              const exists = current.includes(token);
                              const next = exists ? current.filter((t) => t !== token) : [...current, token];
                              if (!exists && !meanings[token]?.dict && !meanings[token]?.context) {
                                void fetchMeaning(token, studySentence);
                              }
                              return { ...prev, [studyBubbleKey]: next };
                            });
                          }}
                        >
                          <Text style={styles.tokenBtnText}>{token}</Text>
                        </Pressable>
                      ))}
                  </View>
                  {(selectedTokensByBubble[studyBubbleKey] ?? []).length > 0 && (
                    <View style={styles.selectedWrap}>
                      <Text style={styles.modalLabel}>선택 단어</Text>
                      <View style={styles.selectedList}>
                        {(selectedTokensByBubble[studyBubbleKey] ?? []).map((tok, i) => {
                          const m = meanings[tok];
                          return (
                            <View key={`${tok}-${i}`} style={styles.selectedToken}>
                              <Text style={styles.selectedTokenText}>{tok}</Text>
                              <View style={styles.meaningBox}>
                                {m?.loading ? (
                                  <Text style={styles.meaningText}>뜻풀이 불러오는 중...</Text>
                                ) : m?.error ? (
                                  <Text style={styles.meaningError}>불러오기 실패: {m.error}</Text>
                                ) : (
                                  <>
                                    {!!m?.dict && (
                                      <Text style={styles.meaningText}>사전: {m.dict}</Text>
                                    )}
                                    {!!m?.context && (
                                      <Text style={styles.meaningText}>문맥: {m.context}</Text>
                                    )}
                                    {!m?.dict && !m?.context && (
                                      <Text style={styles.meaningText}>뜻풀이를 불러옵니다.</Text>
                                    )}
                                  </>
                                )}
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </>
              )}
            </ScrollView>

            <View style={styles.modalButtonsRow}>
              <Pressable style={[styles.modalBtn, styles.modalBtnGhost]} onPress={closeStudyModal}>
                <Text style={styles.modalBtnGhostText}>닫기</Text>
              </Pressable>
              <Pressable style={styles.modalBtn} onPress={handleSearchVocabulary}>
                <Text style={styles.modalBtnText}>사전 검색</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 시작 선택 또는 하단 마이크 버튼 */}
      {showStartChoice ? (
        <View style={styles.startCard}>
          <Text style={styles.startTitle}>대화를 어떻게 시작할까요?</Text>
          <Text style={styles.startDesc}>일상처럼 내가 먼저 말하거나, NPC가 먼저 인사하도록 선택하세요.</Text>
          <View style={styles.startButtonsRow}>
            <Pressable style={[styles.startBtn, styles.startBtnGhost]} onPress={beginNpcFirst}>
              <Text style={styles.startBtnGhostText}>NPC가 먼저 인사</Text>
            </Pressable>
            <Pressable style={styles.startBtn} onPress={beginPlayerFirst}>
              <Text style={styles.startBtnText}>먼저 말걸기</Text>
            </Pressable>
          </View>
          <Pressable
            style={styles.historyBtn}
            onPress={() => navigation.navigate('Conversations', { encounterId: encounter.id, npcId: conversationNpcId })}
          >
            <Text style={styles.historyBtnText}>이전 대화 보기</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.actionRow}>
          <Pressable
            style={styles.historyBtnInline}
            onPress={() => navigation.navigate('Conversations', { encounterId: encounter.id, npcId: conversationNpcId })}
          >
            <Text style={styles.historyBtnText}>이전 대화 보기</Text>
          </Pressable>

          {isHistory ? (
            <View style={styles.actionButtonsRow}>
              <Pressable
                style={[styles.micBtn, styles.resumeBtn]}
                onPress={handleResumeFromHistory}
              >
                <Text style={styles.micBtnText}>▶ 상황 이어가기</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.actionButtonsRow}>
              <Pressable
                style={[styles.tutorBtn, tutorDisabled && styles.micBtnDisabled]}
                onPress={handleTutorPress}
                disabled={tutorDisabled}
              >
                <Text style={styles.tutorBtnText}>
                  {isRecordingTutor ? '🔴 튜터 녹음 중... (누르면 전송)' : '튜터'}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.micBtn, recorder.state === 'RECORDING' && styles.micBtnHot, micDisabled && styles.micBtnDisabled]}
                onPress={handleMicPress}
                disabled={micDisabled}
              >
                <Text style={styles.micBtnText}>
                  {isRecordingNpc 
                    ? '🔴 녹음 중... (누르면 전송)' 
                    : convo.isLocked 
                    ? '⏳ AI 응답 중...'
                    : '🎤 말하기'}
                </Text>
                {Platform.OS === 'web' && (
                  <Text style={styles.micBtnSub}>Space</Text>
                )}
              </Pressable>
            </View>
          )}
        </View>
      )}

      {renderHistoryModal()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#070b16', padding: TILE },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000', gap: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: TILE,
  },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  headerSpacer: { width: 60 },
  backBtn: {
    width: PX * 2,
    borderWidth: 2,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: TILE,
    alignItems: 'center',
    backgroundColor: '#101A35',
  },
  resumeBtn: {
    backgroundColor: '#1F7A3D',
    borderColor: '#2A8A52',
  },
  btn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: '#13224A',
  },
  backText: { color: 'white', fontWeight: '900', fontSize: 12 },

  body: { flex: 1, alignItems: 'center', width: '100%', paddingHorizontal: 14 },
  portraitContainer: {
    width: PX * 3,
    height: PX * 3,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F1730',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#4C6FFF',
    marginBottom: 6,
    alignSelf: 'center',
  },
  portraitImage: {
    width: 80,
    height: 80,
  },
  topRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    maxHeight: 180,
    marginTop: TILE / 2,
    marginBottom: 4,
  },
  topRowCentered: {
    justifyContent: 'center',
  },
  propsColumn: {
    flex: 1,
  },
  portraitColumn: {
    width: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitColumnFull: {
    width: undefined as any,
    flex: 1,
    alignItems: 'center',
  },
  vpCard: {
    backgroundColor: '#0F1730',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    padding: 8,
    gap: 2,
    marginBottom: 6,
  },
  vpType: { color: '#4C6FFF', fontSize: 10, fontWeight: '900' },
  vpTitle: { color: '#DDE6FF', fontSize: 12, fontWeight: '800' },
  vpLine: { color: '#B7C0D8', fontSize: 11, lineHeight: 16 },
  vpBody: { color: '#B7C0D8', fontSize: 11, lineHeight: 16 },
  vpImage: { width: '100%', height: 80, borderRadius: 6 },
  
  npcName: { color: '#4C6FFF', fontSize: 18, fontWeight: '900', textAlign: 'center', marginBottom: 2 },
  encounterTitle: { color: '#B7C0D8', fontSize: 13, fontWeight: '700', textAlign: 'center', marginBottom: 12 },

  conversationScroll: {
    flex: 1,
    width: '100%',
  },
  conversationContent: {
    paddingBottom: 12,
    gap: 12,
  },
  turnBlock: {
    width: '100%',
    gap: 8,
  },
  playerBubbleWrapper: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
  },
  playerBubble: {
    backgroundColor: '#4C6FFF',
    borderRadius: 16,
    borderTopRightRadius: 4,
    padding: TILE,
    borderWidth: 2,
    borderColor: '#9fb7ff',
  },
  bubbleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  playerLabel: {
    color: '#B7D0FF',
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },
  playerText: {
    color: 'white',
    fontSize: 14,
    lineHeight: 20,
  },
  buttonGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  replayBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  replayBtnText: {
    fontSize: 14,
  },
  smallBtnNpc: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#4C6FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnPlayer: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#1F2B55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: {
    fontSize: 12,
    color: 'white',
  },
  npcBubbleWrapper: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
  },
  npcBubble: {
    backgroundColor: '#0B1020',
    borderWidth: 2,
    borderColor: '#1B2A55',
    borderRadius: 16,
    borderTopLeftRadius: 4,
    padding: TILE,
  },
  npcLabel: {
    color: '#7E8DB8',
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },
  npcText: {
    color: 'white',
    fontSize: 14,
    lineHeight: 20,
  },
  noteBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  noteBtnText: {
    fontSize: 14,
  },
  loadingBubble: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0B1020',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  loadingText: {
    color: '#7E8DB8',
    fontSize: 12,
  },
  errorText: {
    color: '#FF3B30',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '96%',
    height: '92%',
    backgroundColor: '#0B1020',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#1B2A55',
    padding: TILE,
    gap: TILE,
  },
  modalTitle: { color: 'white', fontSize: 16, fontWeight: '900' },
  modalHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalMiniBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
  },
  modalMiniBtnDisabled: { opacity: 0.75 },
  modalMiniBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },
  modalLabel: { color: '#7E8DB8', fontSize: 12, fontWeight: '700' },
  modalSnippet: {
    color: 'white',
    fontSize: 13,
    lineHeight: 18,
    backgroundColor: '#101A35',
    borderRadius: 10,
    padding: 10,
  },
  modalSelectionGroup: {
    borderWidth: 1,
    borderColor: '#263258',
    backgroundColor: '#0B1020',
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  modalSelectionGroupActive: {
    borderColor: '#4C6FFF',
    backgroundColor: '#0E1733',
  },
  modalSelectionTitle: { color: '#D6E2FF', fontWeight: '900', fontSize: 12 },
  modalSelectionSnippet: { color: '#B7C0D8', fontWeight: '700', fontSize: 11, lineHeight: 15 },
  selectionTokensInline: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectionTokenInline: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  selectionTokenInlineText: { color: '#E6EAF5', fontWeight: '900', fontSize: 12 },
  modalButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  tokenWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 0,
    marginBottom: 4,
  },
  tokenBtn: {
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 3,
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
    alignSelf: 'flex-start',
    marginRight: 4,
    marginBottom: 4,
  },
  tokenBtnActive: {
    backgroundColor: '#4C6FFF',
    borderColor: '#4C6FFF',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderWidth: 1,
  },
  tokenBtnActiveNpc: {
    backgroundColor: '#4C6FFF',
    borderColor: '#4C6FFF',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderWidth: 1,
  },
  tokenBtnActivePlayer: {
    backgroundColor: '#0B1020',
    borderColor: '#1B2A55',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderWidth: 1,
  },
  tokenBtnBubble: {
    paddingVertical: 0,
  },
  tokenBtnText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '800',
  },
  selectedWrap: {
    marginTop: 4,
    gap: 6,
  },
  selectedList: {
    gap: 8,
  },
  selectedToken: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#0F1730',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  selectedTokenText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '800',
  },
  meaningBox: {
    marginTop: 6,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
    gap: 6,
  },
  meaningText: {
    color: 'white',
    fontSize: 13,
    lineHeight: 18,
  },
  meaningError: {
    color: '#FF8A80',
    fontSize: 13,
  },
  translateText: {
    color: '#B7C0D8',
    fontSize: 12,
    marginTop: 6,
  },
  translateError: {
    color: '#FF8A80',
    fontSize: 12,
    marginTop: 6,
  },
  modalBtn: {
    backgroundColor: '#4C6FFF',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  modalBtnText: { color: 'white', fontWeight: '900', fontSize: 13 },
  modalBtnDisabled: { opacity: 0.6 },
  modalBtnGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  modalBtnGhostText: { color: '#B7C0D8', fontWeight: '800', fontSize: 13 },
  tutorSectionTitle: {
    color: '#9EF0B6',
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 4,
  },
  tutorBubbleWrapper: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
  },
  tutorBubble: {
    backgroundColor: '#0F2614',
    borderWidth: 1,
    borderColor: '#1E6A33',
    borderRadius: 12,
    padding: 12,
  },
  tutorLabel: {
    color: '#9EF0B6',
    fontSize: 11,
    fontWeight: '800',
    flex: 1,
  },
  tutorText: {
    color: '#D8FFE4',
    fontSize: 14,
    lineHeight: 20,
  },
  tutorUserBubble: {
    backgroundColor: '#66F077', // slightly darker than before for readability
    borderWidth: 1,
    borderColor: '#4DC75F',
  },
  tutorUserLabel: {
    color: '#0A2A10',
  },
  tutorUserText: {
    color: '#0A2A10',
  },
  smallBtnTutor: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#1E6A33',
    alignItems: 'center',
    justifyContent: 'center',
  },

  actionRow: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    paddingTop: 8,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  startCard: {
    paddingHorizontal: 14,
    paddingBottom: 16,
    paddingTop: 14,
    backgroundColor: '#0F1730',
    borderTopWidth: 1,
    borderTopColor: '#1B2A55',
    gap: 10,
  },
  startTitle: {
    color: 'white',
    fontSize: 15,
    fontWeight: '900',
  },
  startDesc: {
    color: '#B7C0D8',
    fontSize: 12,
  },
  startButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  historyBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#0F1730',
  },
  historyBtnInline: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#0F1730',
    marginBottom: 8,
  },
  historyBtnText: {
    color: '#B7C0D8',
    fontWeight: '800',
    fontSize: 12,
  },
  startBtn: {
    flex: 1,
    backgroundColor: '#4C6FFF',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#4C6FFF',
  },
  startBtnText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 13,
  },
  startBtnGhost: {
    flex: 1,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  startBtnGhostText: {
    color: '#B7C0D8',
    fontWeight: '800',
    fontSize: 13,
  },
  micBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: TILE,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
    borderWidth: 2,
    borderColor: '#9fb7ff',
  },
  micBtnHot: {
    backgroundColor: '#FF3B30',
  },
  micBtnDisabled: {
    opacity: 0.5,
  },
  micBtnText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 16,
  },
  micBtnSub: {
    color: '#DDE6FF',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  tutorBtn: {
    width: PX * 3,
    borderRadius: 14,
    paddingVertical: TILE,
    alignItems: 'center',
    backgroundColor: '#1F2B55',
    borderWidth: 2,
    borderColor: '#2A3C68',
  },
  tutorBtnText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 13,
  },

  h1: { color: 'white', fontSize: 16, fontWeight: '900' },
  p: { color: '#B7C0D8', fontSize: 12 },
  muted: { color: '#7E8DB8', fontSize: 12 },
  meta: { color: '#7E8DB8', fontSize: 11 },
  historyContent: {
    paddingVertical: 8,
    gap: 8,
  },
  historyBlock: {
    gap: 6,
  },
  historyBubblePlayer: {
    backgroundColor: '#1F2B55',
    borderRadius: 10,
    padding: 10,
  },
  historyBubbleNpc: {
    backgroundColor: '#0B1020',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1B2A55',
  },
  historyLabel: {
    color: '#7E8DB8',
    fontSize: 11,
    marginBottom: 4,
    fontWeight: '700',
  },
  historyText: {
    color: 'white',
    fontSize: 13,
    lineHeight: 18,
  },
});
