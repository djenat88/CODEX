import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { usePttRecorder } from '../hooks/usePttRecorder';
import { type SttLanguage, transcribeAudio } from '../services/openai/whisper';
import { generateVoiceChatReply, type VoiceChatMessage } from '../services/openai/voiceChat';
import { mockSpeak, stopSpeaking } from '../services/mock/mockTts';
import { ClerkPortrait } from '../components/NpcPortrait';
import { translateToKorean } from '../services/openai/translate';
import { askTutor } from '../services/openai/tutorChat';
import { lookupWord } from '../services/openai/wordLookup';
import { getPronunciationFeedback, type PronunciationFeedback } from '../services/openai/pronunciationCoach';
import type { StudyNoteExtract } from '../services/openai/studyNotes';
import {
  clearVoiceChatHistory,
  deleteVoiceChatHistorySession,
  loadVoiceChatHistory,
  type VoiceChatHistorySession,
  type VoiceChatTimelineMessage,
  upsertVoiceChatHistorySession,
} from '../storage/voiceChatHistoryStorage';
import { getActiveUserId } from '../storage/userProfileStorage';
import { loadStudySelections, upsertStudySelection } from '../storage/studySelectionStorage';
// Study note extract/save disabled for now (manual workflow)

type Props = NativeStackScreenProps<RootStackParamList, 'Encounter'>;

type MessageBubblesProps = {
  messages: VoiceChatTimelineMessage[];
  speakingId: string | null;
  getDisplayedText: (m: VoiceChatTimelineMessage) => string;
  onReplay: (m: VoiceChatTimelineMessage) => Promise<void>;
  onUndo: (messageId: string) => void;
  onToggle: (m: VoiceChatTimelineMessage) => void;
  onMemo: (m: VoiceChatTimelineMessage, displayText: string) => void;
  memoBusyById: Record<string, boolean>;
  onSelectToken: (m: VoiceChatTimelineMessage, word: string) => void;
  selectedWordsByMessage: Record<string, string[]>;
};

const MessageBubbles = React.memo(function MessageBubbles(props: MessageBubblesProps) {
  const { messages, speakingId, getDisplayedText, onReplay, onUndo, onToggle, onMemo, memoBusyById, onSelectToken, selectedWordsByMessage } = props;

  return (
    <>
      {messages.map((m) => {
        const isUser = m.speaker === 'user';
        const rowStyle = isUser ? styles.bubbleRowRight : styles.bubbleRowLeft;
        const bubbleStyle =
          m.speaker === 'clerk'
            ? styles.bubbleClerk
            : m.speaker === 'tutor'
              ? styles.bubbleTutor
              : styles.bubbleUser;

        const BubbleContainer: any = Platform.OS === 'web' ? View : Pressable;

        return (
          <View key={m.id} style={[styles.bubbleRow, rowStyle]}>
            <BubbleContainer
              style={[styles.bubble, bubbleStyle, Platform.OS === 'web' ? styles.webSelectableContainer : null]}
              {...(Platform.OS === 'web' ? { dataSet: { msgid: m.id } } : null)}
              {...(Platform.OS === 'web'
                ? null
                : {
                    onPress: () => onToggle(m),
                    accessibilityRole: 'button',
                    accessibilityLabel: 'Toggle translation',
                  })}
            >
              <View style={styles.bubbleTopRow}>
                {Platform.OS === 'web' && m.channel === 'clerk' && (m.speaker === 'user' || m.speaker === 'clerk') && (
                  <Pressable
                    style={styles.toggleInBubbleBtn}
                    onPress={() => onToggle(m)}
                    accessibilityRole="button"
                    accessibilityLabel="Toggle translation"
                  >
                    <Text style={styles.toggleInBubbleBtnText}>가/A</Text>
                  </Pressable>
                )}

                {m.channel === 'clerk' && m.speaker === 'user' && (
                  <Pressable
                    style={styles.undoInBubbleBtn}
                    onPress={() => onUndo(m.id)}
                    accessibilityRole="button"
                    accessibilityLabel="Undo this message"
                  >
                    <Text style={styles.undoInBubbleBtnText}>↩</Text>
                  </Pressable>
                )}

                <Pressable
                  style={[styles.replayBtn, speakingId === m.id ? styles.replayBtnOn : null]}
                  onPress={() => void onReplay(m)}
                  accessibilityRole="button"
                  accessibilityLabel="Replay audio"
                >
                  <Text style={styles.replayBtnText}>{speakingId === m.id ? '■' : '▶'}</Text>
                </Pressable>

                <Pressable
                  style={[styles.memoBtn, memoBusyById[m.id] ? styles.memoBtnOn : null]}
                  onPress={() => void onMemo(m, getDisplayedText(m))}
                  disabled={!!memoBusyById[m.id]}
                  accessibilityRole="button"
                  accessibilityLabel="Create study note"
                >
                  {memoBusyById[m.id] ? <ActivityIndicator size="small" /> : <Text style={styles.memoBtnText}>Note</Text>}
                </Pressable>
              </View>

              <View style={styles.bubbleTokenWrap}>
                {getDisplayedText(m)
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean)
                  .map((tok, idx) => {
                    const clean = tok.replace(/[?!.,;:]+$/g, '');
                    if (!clean) return null;
                    const selected = (selectedWordsByMessage[m.id] ?? []).some(
                      (t) => t.toLowerCase() === clean.toLowerCase()
                    );
                    return (
                      <Pressable
                        key={`${m.id}-tok-${idx}`}
                        style={[styles.bubbleToken, selected ? styles.bubbleTokenActive : null]}
                        onPress={() => void onSelectToken(m, clean)}
                      >
                        <Text style={[styles.bubbleTokenText, selected ? styles.bubbleTokenTextActive : null]}>{tok}</Text>
                      </Pressable>
                    );
                  })}
              </View>
              {Platform.OS === 'web' && m.channel === 'clerk' && m.speaker === 'clerk' && (
                <Text style={styles.tapHintInline}>toggle: click / E</Text>
              )}
              {Platform.OS === 'web' && m.channel === 'clerk' && m.speaker === 'user' && (
                <Text style={styles.tapHintInline}>toggle: click / Q</Text>
              )}
              {Platform.OS === 'web' && m.channel === 'tutor' && (
                <Text style={styles.tapHintInline}>tutor: click / T</Text>
              )}
            </BubbleContainer>
          </View>
        );
      })}
    </>
  );
});

export function VoiceChatScreen({ navigation, route }: Props) {
  const encounterId = route.params.encounterId;
  const encounterLabel = route.params.encounterId || 'Encounter';
  const recorder = usePttRecorder();
  const practiceRecorder = usePttRecorder();

  const [messages, setMessages] = useState<VoiceChatTimelineMessage[]>([]);
  const [isTranscriptOpen, setIsTranscriptOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historySessions, setHistorySessions] = useState<VoiceChatHistorySession[]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);

  const [tutorMode, setTutorMode] = useState(false);
  const [sttLanguage, setSttLanguage] = useState<SttLanguage>('auto');

  const [recordTarget, setRecordTarget] = useState<'clerk' | 'tutor' | null>(null);
  const recordTargetRef = useRef<'clerk' | 'tutor' | null>(null);
  useEffect(() => {
    recordTargetRef.current = recordTarget;
  }, [recordTarget]);
  const [tutorBusy, setTutorBusy] = useState(false);

  const [selectedText, setSelectedText] = useState('');
  const [selectionContext, setSelectionContext] = useState<VoiceChatTimelineMessage | null>(null);
  const [isWordOpen, setIsWordOpen] = useState(false);
  const [wordBusy, setWordBusy] = useState(false);
  const [wordResult, setWordResult] = useState<string | null>(null);

  const [isStudyOpen, setIsStudyOpen] = useState(false);
  const [studySource, setStudySource] = useState<VoiceChatTimelineMessage | null>(null);
  const [studyDisplayText, setStudyDisplayText] = useState('');
  const [studyExtract, setStudyExtract] = useState<StudyNoteExtract | null>(null);
  const [studyError, setStudyError] = useState<string | null>(null);
  const [studySelectedWords, setStudySelectedWords] = useState<string[]>([]);
  type StudyLookupEntry = { id: number; word: string; status: 'BUSY' | 'DONE' | 'ERROR'; result?: string | null; error?: string | null };
  const [studyLookups, setStudyLookups] = useState<StudyLookupEntry[]>([]);
  const studyLookupIdRef = useRef(0);
  const studyActiveWords = useMemo(() => new Set(studySelectedWords.map((w) => w.toLowerCase())), [studySelectedWords]);
  const [studyFullKo, setStudyFullKo] = useState<string | null>(null);
  const [studyFullKoBusy, setStudyFullKoBusy] = useState(false);
  const [studyFullKoError, setStudyFullKoError] = useState<string | null>(null);
  const [isFullOpen, setIsFullOpen] = useState(true);
  const [isListenOpen, setIsListenOpen] = useState(true);
  const [isLookupOpen, setIsLookupOpen] = useState(true);

  const studyTokens = useMemo(() => {
    return (studyDisplayText || studySource?.content || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((tok, idx) => {
        const clean = tok.replace(/[?!]+$/g, '');
        return { raw: tok, clean, idx };
      })
      .filter((t) => t.clean);
  }, [studyDisplayText, studySource]);

  const selectedSentence = useMemo(() => {
    const selected = studyTokens.filter((t) => studyActiveWords.has(t.clean.toLowerCase()));
    return selected.map((t) => t.raw).join(' ');
  }, [studyActiveWords, studyTokens]);

  const encounterSessionId = useMemo(() => {
    if (currentSessionId && sessionStartedAt) return `${encounterId}-${currentSessionId}`;
    return encounterId;
  }, [encounterId, currentSessionId, sessionStartedAt]);

  const encounterSessionLabel = useMemo(() => {
    if (!sessionStartedAt) return encounterLabel;
    const d = new Date(sessionStartedAt);
    const hh = d.getHours().toString().padStart(2, '0');
    const mm = d.getMinutes().toString().padStart(2, '0');
    return `${encounterLabel} · 세션 ${hh}:${mm}`;
  }, [encounterLabel, sessionStartedAt]);

  const selectedSegments = useMemo(() => {
    const tokens = studyTokens.filter((t) => studyActiveWords.has(t.clean.toLowerCase()));
    if (tokens.length === 0) return [] as Array<{ id: number; text: string }>;
    const segments: Array<{ id: number; text: string }> = [];
    let current: string[] = [];
    let segId = 0;
    let lastIdx = -2;
    for (const t of tokens) {
      if (t.idx === lastIdx + 1) {
        current.push(t.raw);
      } else {
        if (current.length > 0) {
          segments.push({ id: segId++, text: current.join(' ') });
        }
        current = [t.raw];
      }
      lastIdx = t.idx;
    }
    if (current.length > 0) segments.push({ id: segId++, text: current.join(' ') });
    return segments;
  }, [studyActiveWords, studyTokens]);
  const [practiceTarget, setPracticeTarget] = useState('');
  const [practiceStatus, setPracticeStatus] = useState<'IDLE' | 'RECORDING' | 'TRANSCRIBING' | 'COACHING' | 'ERROR'>('IDLE');
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [practiceAttempts, setPracticeAttempts] = useState<Array<{ id: string; transcript: string; feedback: PronunciationFeedback }>>([]);
  const [memoBusyById, setMemoBusyById] = useState<Record<string, boolean>>({});
  const [activeUserId, setActiveUserId] = useState<string>('');
  const [selectedWordsByMessage, setSelectedWordsByMessage] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      if (route.params?.reopenNote) {
        setIsStudyOpen(true);
        navigation.setParams({ ...route.params, reopenNote: false });
      }
    });
    return unsub;
  }, [navigation, route.params]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    try {
      const id = 'voicechat-web-select-style';
      if (document.getElementById(id)) return;
      const style = document.createElement('style');
      style.id = id;
      style.textContent = `
        /* Allow text selection in RN-web even if app-level styles disable it. */
        body { -webkit-user-select: text; user-select: text; }
        /* Keep buttons from becoming selectable. */
        button, [role="button"] { -webkit-user-select: none; user-select: none; }
      `;
      document.head.appendChild(style);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const uid = await getActiveUserId();
        setActiveUserId(uid);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    if (!activeUserId) return;
    void (async () => {
      try {
        const sel = await loadStudySelections(activeUserId);
        const map: Record<string, string[]> = {};
        for (const s of sel) {
          map[s.messageId] = s.tokens;
        }
        setSelectedWordsByMessage(map);
      } catch {
        // ignore
      }
    })();
  }, [activeUserId]);

  const [searchBtn, setSearchBtn] = useState<{ visible: boolean; left: number; top: number }>({
    visible: false,
    left: 0,
    top: 0,
  });

  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const [isKoreanOn, setIsKoreanOn] = useState(false);
  const [koreanByKey, setKoreanByKey] = useState<Record<string, string>>({});
  const [showKoreanByKey, setShowKoreanByKey] = useState<Record<string, boolean>>({});
  const [translatingByKey, setTranslatingByKey] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<
    'IDLE' | 'RECORDING' | 'STOPPING' | 'TRANSCRIBING' | 'THINKING' | 'SPEAKING' | 'ERROR'
  >('IDLE');
  const [error, setError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const didInitRef = useRef(false);
  const scrollRef = useRef<ScrollView | null>(null);

  const openingLine = 'Hi! What can I get for you today?';

  const buildConversationContext = useCallback(
    (targetId: string) => {
      const idx = messages.findIndex((m) => m.id === targetId);
      if (idx < 0) return '';

      const from = Math.max(0, idx - 6);
      const slice = messages.slice(from, idx + 1);
      return slice
        .map((m) => {
          const who = m.speaker === 'clerk' ? 'CLERK' : m.speaker === 'tutor' ? 'TUTOR' : 'USER';
          return `${who}: ${m.content}`;
        })
        .join('\n');
    },
    [messages],
  );

  const onMemo = useCallback(
    (m: VoiceChatTimelineMessage, displayText: string) => {
      if (memoBusyById[m.id]) return;

      setIsStudyOpen(true);
      setStudySource(m);
      setStudyDisplayText(displayText || m.content || '');
      setStudyExtract(null);
      setStudyError(null);
      setPracticeTarget(displayText || m.content || '');
      setStudySelectedWords([]);
      setStudyLookups([]);

      void (async () => {
        try {
          const uid = activeUserId || (await getActiveUserId());
          if (!activeUserId) setActiveUserId(uid);
          const selections = await loadStudySelections(uid);
          const found = selections.find((s) => s.messageId === m.id);
          if (found) {
            setStudySelectedWords(found.tokens);
            const seeded = found.tokens.map((w, idx) => ({ id: idx, word: w, status: 'BUSY' as const }));
            setStudyLookups(seeded);
            studyLookupIdRef.current = found.tokens.length;

            // Hydrate definitions in the background so saved tokens also show meanings.
            seeded.forEach((entry) => {
              void (async () => {
                try {
                  const res = await lookupWord({ word: entry.word, context: m.content || '' });
                  setStudyLookups((prev) =>
                    prev.map((e) =>
                      e.id === entry.id
                        ? { ...e, status: 'DONE', result: res || '(결과 없음)' }
                        : e,
                    ),
                  );
                } catch (e) {
                  const msg = e instanceof Error ? e.message : String(e);
                  setStudyLookups((prev) =>
                    prev.map((e) => (e.id === entry.id ? { ...e, status: 'ERROR', error: msg } : e)),
                  );
                }
              })();
            });
          }
        } catch {
          // ignore hydration errors
        }
      })();

      // No async extract/save for now; user will handle manually.
      setMemoBusyById((prev) => ({ ...prev, [m.id]: false }));
    },
    [activeUserId, memoBusyById],
  );

  useEffect(() => {
    // Avoid double-running in React 18/19 dev strict mode.
    if (didInitRef.current) return;
    didInitRef.current = true;

    // Load saved history (across previous app runs).
    void (async () => {
      try {
        const sessions = await loadVoiceChatHistory();
        setHistorySessions(sessions);
      } catch {
        // ignore
      }
    })();

    // Create a new session for this screen visit.
    const now = Date.now();
    const newSessionId = `${now}-${Math.random().toString(16).slice(2)}`;
    setCurrentSessionId(newSessionId);
    setSessionStartedAt(now);

    // Seed the conversation with a clerk greeting and speak it.
    const greeting: VoiceChatTimelineMessage = {
      id: `${Date.now()}-clerk-greeting`,
      channel: 'clerk',
      speaker: 'clerk',
      content: openingLine,
      createdAt: Date.now(),
    };
    setMessages([greeting]);

    let cancelled = false;
    (async () => {
      try {
        setStatus('SPEAKING');
        await mockSpeak(openingLine);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setStatus('IDLE');
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the current session to history whenever messages change.
  useEffect(() => {
    if (!currentSessionId) return;
    if (messages.length === 0) return;

    void (async () => {
      try {
        const now = Date.now();
        const existing = historySessions.find((s) => s.id === currentSessionId);
        const createdAt = existing?.createdAt ?? now;
        const session: VoiceChatHistorySession = {
          id: currentSessionId,
          createdAt,
          updatedAt: now,
          messages,
        };
        await upsertVoiceChatHistorySession(session);
        const sessions = await loadVoiceChatHistory();
        setHistorySessions(sessions);
      } catch {
        // ignore
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, currentSessionId]);

  const clerkConversationForModel = useMemo((): VoiceChatMessage[] => {
    return messages
      .filter((m) => m.channel === 'clerk' && (m.speaker === 'user' || m.speaker === 'clerk'))
      .map((m) => ({ role: m.speaker === 'clerk' ? 'assistant' : 'user', content: m.content }));
  }, [messages]);

  const clerkMood = useMemo(() => {
    const last = [...messages]
      .filter((m) => m.channel === 'clerk')
      .slice(-6);
    const lastUser = [...last].reverse().find((m) => m.speaker === 'user')?.content?.toLowerCase() ?? '';
    const lastClerk = [...last].reverse().find((m) => m.speaker === 'clerk')?.content?.toLowerCase() ?? '';

    const negative = ['angry', 'mad', 'upset', 'bad', 'hate', 'terrible', 'no', 'not', "don't", 'wrong', 'problem', 'complain', 'refund'];
    const positive = ['thanks', 'thank you', 'great', 'awesome', 'perfect', 'good', 'nice', 'yes', 'sure'];
    const unsure = ['um', 'hmm', 'maybe', 'not sure', "i don't know", 'what', '?'];

    const hasAny = (hay: string, arr: string[]) => arr.some((w) => hay.includes(w));
    if (hasAny(lastUser, negative) || hasAny(lastClerk, ['sorry', "can't", 'unavailable', 'out of'])) return '😕';
    if (hasAny(lastUser, positive)) return '😊';
    if (hasAny(lastUser, unsure) || lastUser.includes('?')) return '🤔';
    return '🙂';
  }, [messages]);

  const selectedHistorySession = useMemo(() => {
    if (!selectedHistoryId) return null;
    return historySessions.find((s) => s.id === selectedHistoryId) ?? null;
  }, [historySessions, selectedHistoryId]);

  const transcriptMessages = (selectedHistorySession?.messages ?? messages) as VoiceChatTimelineMessage[];

  const transcriptMessagesRef = useRef<VoiceChatTimelineMessage[]>([]);
  useEffect(() => {
    transcriptMessagesRef.current = transcriptMessages;
  }, [transcriptMessages]);

  const messagesRef = useRef<VoiceChatTimelineMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const selectionDirtyRef = useRef(false);

  const getMessageKey = (m: VoiceChatTimelineMessage) => `${m.channel}:${m.speaker}:${m.content}`;

  const ensureKorean = useCallback(async (m: VoiceChatTimelineMessage) => {
    const key = getMessageKey(m);
    if (koreanByKey[key] != null) return;
    if (translatingByKey[key]) return;

    const trimmed = (m.content ?? '').trim();
    if (!trimmed) {
      setKoreanByKey((prev) => ({ ...prev, [key]: '' }));
      return;
    }

    if (trimmed.length > 1200) {
      setKoreanByKey((prev) => ({ ...prev, [key]: '(번역 생략: 문장이 너무 깁니다)' }));
      return;
    }

    setTranslatingByKey((prev) => ({ ...prev, [key]: true }));
    try {
      const ko = await translateToKorean({ text: trimmed });
      setKoreanByKey((prev) => ({ ...prev, [key]: ko }));
    } catch {
      setKoreanByKey((prev) => ({ ...prev, [key]: '(번역 실패)' }));
    } finally {
      setTranslatingByKey((prev) => ({ ...prev, [key]: false }));
    }
  }, [koreanByKey, translatingByKey]);

  const toggleBubbleLanguage = useCallback(
    (m: VoiceChatTimelineMessage) => {
      const key = getMessageKey(m);
      const next = !showKoreanByKey[key];
      setShowKoreanByKey((prev) => ({ ...prev, [key]: next }));
      if (next) void ensureKorean(m);
    },
    [ensureKorean, showKoreanByKey]
  );

  const toggleBubbleToken = useCallback(
    async (m: VoiceChatTimelineMessage, word: string) => {
      const w = word.trim();
      if (!w) return;

      const normalized = w.toLowerCase();
      const current = selectedWordsByMessage[m.id] ?? [];
      const isSelected = current.some((t) => t.toLowerCase() === normalized);
      const nextTokens = isSelected ? current.filter((t) => t.toLowerCase() !== normalized) : [...current, w];

      setSelectedWordsByMessage((prev) => ({ ...prev, [m.id]: nextTokens }));
      if (studySource?.id === m.id) {
        setStudySelectedWords(nextTokens);
      }

      try {
        const uid = activeUserId || (await getActiveUserId());
        if (!activeUserId) setActiveUserId(uid);
        await upsertStudySelection(uid, {
          messageId: m.id,
          messageCreatedAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          sourceText: m.content || '',
          tokens: nextTokens,
          encounterId: encounterSessionId,
          encounterTitle: encounterSessionLabel,
        });
      } catch {
        // ignore persist errors
      }
    },
    [activeUserId, encounterSessionId, encounterSessionLabel, selectedWordsByMessage, studySource]
  );

  const getDisplayedText = useCallback(
    (m: VoiceChatTimelineMessage) => {
      const k = getMessageKey(m);
      const showKo = !!showKoreanByKey[k];
      if (!showKo) return m.content;
      const ko = koreanByKey[k];
      if (typeof ko === 'string' && ko.trim().length > 0) return ko;
      const pending = !!translatingByKey[k];
      return pending ? '…' : m.content;
    },
    [koreanByKey, showKoreanByKey, translatingByKey]
  );

  const onReplay = useCallback(async (m: VoiceChatTimelineMessage) => {
    try {
      setError(null);
      setSpeakingId(m.id);
      setStatus('SPEAKING');
      await mockSpeak(m.content);
    } catch (e) {
      setStatus('ERROR');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSpeakingId(null);
      setStatus('IDLE');
    }
  }, []);

  const clearSelection = () => {
    setSelectedText('');
    setSearchBtn((prev) => ({ ...prev, visible: false }));
    if (Platform.OS === 'web') {
      try {
        const sel = window.getSelection();
        sel?.removeAllRanges();
      } catch {
        // ignore
      }
    }
  };

  const openWordLookup = async () => {
    const word = selectedText.trim();
    if (!word) return;
    if (wordBusy) return;
    setWordBusy(true);
    setWordResult(null);
    setIsWordOpen(true);

    try {
      const context = selectionContext?.content ?? '';
      const res = await lookupWord({ word, context });
      setWordResult(res || '(결과 없음)');
    } catch (e) {
      setWordResult(e instanceof Error ? e.message : String(e));
    } finally {
      setWordBusy(false);
    }
  };

  const doStudyLookup = async (nextWord?: string) => {
    const word = (nextWord ?? '').trim();
    if (!word || !studySource) return;

    const normalized = word.toLowerCase();
    const isSelected = studySelectedWords.some((w) => w.toLowerCase() === normalized);

    const persist = async (words: string[]) => {
      try {
        const uid = activeUserId || (await getActiveUserId());
        if (!activeUserId) setActiveUserId(uid);
        await upsertStudySelection(uid, {
          messageId: studySource.id,
          messageCreatedAt: typeof studySource.createdAt === 'number' ? studySource.createdAt : Date.now(),
          sourceText: studySource.content || '',
          tokens: words,
          encounterId: encounterSessionId,
          encounterTitle: encounterSessionLabel,
        });
      } catch {
        // ignore persist errors
      }
    };

    if (isSelected) {
      setStudySelectedWords((prev) => {
        const next = prev.filter((w) => w.toLowerCase() !== normalized);
        setSelectedWordsByMessage((map) => ({ ...map, [studySource.id]: next }));
        void persist(next);
        return next;
      });
      setStudyLookups((prev) => prev.filter((entry) => entry.word.toLowerCase() !== normalized));
      return;
    }

    setStudySelectedWords((prev) => {
      const next = [...prev, word];
      setSelectedWordsByMessage((map) => ({ ...map, [studySource.id]: next }));
      void persist(next);
      return next;
    });

    const id = studyLookupIdRef.current++;
    setStudyLookups((prev) => [...prev, { id, word, status: 'BUSY' }]);

    try {
      const res = await lookupWord({ word, context: studySource?.content ?? '' });
      setStudyLookups((prev) =>
        prev.map((entry) =>
          entry.id === id
            ? { ...entry, status: 'DONE', result: res || '(결과 없음)' }
            : entry
        ),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setStudyLookups((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, status: 'ERROR', error: msg } : entry)),
      );
    }
  };

  const doTranslateFull = async () => {
    const text = (studyDisplayText || studySource?.content || '').trim();
    if (!text || studyFullKoBusy) return;
    if (text.length > 1200) {
      setStudyFullKo('(번역 생략: 문장이 너무 깁니다)');
      return;
    }
    setStudyFullKoBusy(true);
    setStudyFullKoError(null);
    try {
      const ko = await translateToKorean({ text });
      setStudyFullKo(ko);
    } catch (e) {
      setStudyFullKoError(e instanceof Error ? e.message : String(e));
    } finally {
      setStudyFullKoBusy(false);
    }
  };

  const resetPractice = () => {
    setPracticeAttempts([]);
    setPracticeError(null);
    setPracticeStatus('IDLE');
  };

  const doPracticeRecord = async () => {
    if (!practiceTarget.trim()) {
      setPracticeError('연습할 문장이 없습니다. (소스 말풍선이 비어있음)');
      return;
    }

    if (practiceStatus === 'RECORDING') {
      try {
        setPracticeStatus('TRANSCRIBING');
        const audio = await practiceRecorder.stop();
        const transcript = await transcribeAudio((audio as any)?.sttKey ?? audio.uri, { language: 'auto' });
        setPracticeStatus('COACHING');
        const feedback = await getPronunciationFeedback({ targetText: practiceTarget, transcript });
        setPracticeAttempts((prev) => [
          ...prev,
          { id: `${Date.now()}`, transcript, feedback },
        ].slice(-4));
        setPracticeStatus('IDLE');
        setPracticeError(null);
      } catch (e) {
        setPracticeStatus('ERROR');
        setPracticeError(e instanceof Error ? e.message : String(e));
      }
      return;
    }

    // start
    try {
      setPracticeError(null);
      setPracticeStatus('RECORDING');
      await practiceRecorder.start();
    } catch (e) {
      setPracticeStatus('ERROR');
      setPracticeError(e instanceof Error ? e.message : String(e));
    }
  };

  const undoFromBubble = useCallback((messageId: string) => {
    if (!messageId) return;
    try {
      stopSpeaking();
    } catch {
      // ignore
    }
    setSpeakingId(null);
    setError(null);
    setStatus('IDLE');

    setMessages((prev) => {
      const startIdx = prev.findIndex((m) => m.id === messageId);
      if (startIdx < 0) return prev;

      // Remove the selected bubble and all subsequent clerk-channel messages.
      // This lets the user re-say from that point when STT was wrong.
      return prev.filter((m, idx) => {
        if (idx < startIdx) return true;
        if (idx === startIdx) return false;
        if (m.channel === 'clerk') return false;
        return true;
      });
    });

    clearSelection();
  }, []);

  useEffect(() => {
    if (!isKoreanOn) return;
    if (!isTranscriptOpen) return;
    if (transcriptMessages.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        for (const m of transcriptMessages) {
          if (!isKoreanOn || cancelled) return;
          const key = getMessageKey(m);
          setShowKoreanByKey((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
          if (koreanByKey[key] != null) continue;
          await ensureKorean(m);
        }
      } catch {
        // ignore
      }
    })();

    return () => {
      cancelled = true;
    };
    // Intentionally exclude koreanByKey from deps to avoid re-running on each translation update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isKoreanOn, isTranscriptOpen, transcriptMessages]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handler = (e: KeyboardEvent) => {
      // Ignore when modifier keys are held.
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      const key = e.key.toLowerCase();
      if (key === 't') {
        setTutorMode((prev) => !prev);
        e.preventDefault();
        return;
      }

      if (key !== 'q' && key !== 'e') return;

      const list = isTranscriptOpen ? transcriptMessagesRef.current : messagesRef.current;
      const wantSpeaker = key === 'q' ? 'user' : 'clerk';
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const m = list[i];
        if (m.channel === 'clerk' && m.speaker === wantSpeaker) {
          toggleBubbleLanguage(m);
          e.preventDefault();
          return;
        }
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isTranscriptOpen, showKoreanByKey]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    // IMPORTANT: Do NOT set React state during `selectionchange` on web.
    // It fires continuously while dragging, and rerenders can collapse the selection.
    const onSelectionChange = () => {
      selectionDirtyRef.current = true;
    };

    const syncSelectionToState = () => {
      if (!selectionDirtyRef.current) return;
      selectionDirtyRef.current = false;

      try {
        const sel = window.getSelection();
        const txt = (sel?.toString() ?? '').trim();
        const normalized = txt.length <= 120 ? txt : txt.slice(0, 120);
        setSelectedText(normalized);

        if (!normalized) {
          setSelectionContext(null);
          setSearchBtn((prev) => ({ ...prev, visible: false }));
          return;
        }

        // Find which bubble the selection belongs to using data-msgid.
        const anchor = sel?.anchorNode as any;
        const focus = sel?.focusNode as any;
        const startEl: HTMLElement | null = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement) ?? null;
        const endEl: HTMLElement | null = (focus?.nodeType === 1 ? focus : focus?.parentElement) ?? null;
        const findMsgId = (el: HTMLElement | null) => {
          let cur: HTMLElement | null = el;
          while (cur) {
            const ds: any = (cur as any).dataset;
            if (ds && ds.msgid) return String(ds.msgid);
            cur = cur.parentElement;
          }
          return null;
        };
        const msgId = findMsgId(startEl) ?? findMsgId(endEl);
        if (msgId) {
          const msg = messagesRef.current.find((m) => m.id === msgId) ?? null;
          setSelectionContext(msg);
        } else {
          setSelectionContext(null);
        }

        // Position the search button near the selection.
        const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
        const rect = range?.getBoundingClientRect();
        if (!rect) {
          setSearchBtn((prev) => ({ ...prev, visible: false }));
          return;
        }
        const margin = 8;
        const left = Math.max(margin, Math.min(window.innerWidth - 70, rect.right + margin));
        const top = Math.max(margin, Math.min(window.innerHeight - 40, rect.top - 6));
        setSearchBtn({ visible: true, left, top });
      } catch {
        // ignore
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('mouseup', syncSelectionToState);
    window.addEventListener('keyup', syncSelectionToState);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('mouseup', syncSelectionToState);
      window.removeEventListener('keyup', syncSelectionToState);
    };
  }, []);

  const cycleSttLanguage = () => {
    setSttLanguage((prev) => {
      if (prev === 'auto') return 'en';
      if (prev === 'en') return 'ko';
      return 'auto';
    });
  };

  const handlePressTalk = async (target: 'clerk' | 'tutor') => {
    setError(null);

    // Interrupt while speaking
    if (status === 'SPEAKING') {
      stopSpeaking();
      setStatus('IDLE');
      return;
    }

    // Stop & send
    if (recorder.state === 'RECORDING') {
      if (recordTargetRef.current !== target) return;
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        setStatus('STOPPING');
        const audio = await recorder.stop();

        const size = (audio as any)?.size as number | undefined;
        if (Platform.OS === 'web' && size != null && size < 8000) {
          setStatus('ERROR');
          setError('Recording too short. Please speak for at least 1 second.');
          return;
        }

        setStatus('TRANSCRIBING');
        const transcript = await transcribeAudio((audio as any)?.sttKey ?? audio.uri, {
          language: sttLanguage,
        });

        if (target === 'tutor') {
          setError(null);
          setTutorBusy(true);
          try {
            const now = Date.now();
            const qMsg: VoiceChatTimelineMessage = {
              id: `${now}-tutor-q`,
              channel: 'tutor',
              speaker: 'user',
              content: transcript,
              createdAt: now,
            };
            const nextTimeline = [...messagesRef.current, qMsg];
            setMessages(nextTimeline);

            setStatus('THINKING');
            const tutorReply = await askTutor({
              clerkConversation: clerkConversationForModel,
              questionKorean: transcript,
            });

            const aMsg: VoiceChatTimelineMessage = {
              id: `${Date.now()}-tutor-a`,
              channel: 'tutor',
              speaker: 'tutor',
              content: tutorReply,
              createdAt: Date.now(),
            };
            setMessages((prev) => [...prev, aMsg]);

            setStatus('SPEAKING');
            await mockSpeak(tutorReply);
            setStatus('IDLE');
          } finally {
            setTutorBusy(false);
          }
          setRecordTarget(null);
          return;
        }

        const now = Date.now();
        const userMsg: VoiceChatTimelineMessage = {
          id: `${now}-user`,
          channel: 'clerk',
          speaker: 'user',
          content: transcript,
          createdAt: now,
        };

        const nextTimeline = [...messagesRef.current, userMsg];
        setMessages(nextTimeline);

        const clerkMessages: VoiceChatMessage[] = nextTimeline
          .filter((m) => m.channel === 'clerk' && (m.speaker === 'user' || m.speaker === 'clerk'))
          .map((m) => ({ role: m.speaker === 'clerk' ? 'assistant' : 'user', content: m.content }));

        setStatus('THINKING');
        const reply = await generateVoiceChatReply({ messages: clerkMessages });

        const clerkMsg: VoiceChatTimelineMessage = {
          id: `${Date.now()}-clerk`,
          channel: 'clerk',
          speaker: 'clerk',
          content: reply,
          createdAt: Date.now(),
        };
        const withClerk = [...nextTimeline, clerkMsg];
        setMessages(withClerk);

        setStatus('SPEAKING');
        await mockSpeak(reply);

        setStatus('IDLE');
      } catch (e) {
        setStatus('ERROR');
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        inFlightRef.current = false;
        setRecordTarget(null);
      }
      return;
    }

    // Start recording
    if (status !== 'IDLE' && status !== 'ERROR') return;
    try {
      setRecordTarget(target);
      setStatus('RECORDING');
      await recorder.start();
    } catch (e) {
      setStatus('ERROR');
      setError(e instanceof Error ? e.message : String(e));
      setRecordTarget(null);
    }
  };

  const onPressClerkTalk = async () => handlePressTalk('clerk');
  const onPressTutorTalk = async () => handlePressTalk('tutor');

  const clerkButtonText =
    status === 'SPEAKING'
      ? 'Stop speaking'
      : recorder.state === 'RECORDING' && recordTarget === 'clerk'
        ? 'STOP (send)'
        : status === 'TRANSCRIBING'
          ? 'Transcribing…'
          : status === 'THINKING'
            ? 'Thinking…'
            : 'TALK';

  const tutorButtonText =
    status === 'SPEAKING'
      ? 'Stop speaking'
      : recorder.state === 'RECORDING' && recordTarget === 'tutor'
        ? 'STOP (send)'
        : status === 'TRANSCRIBING'
          ? 'Transcribing…'
          : status === 'THINKING'
            ? 'Thinking…'
            : 'AI Tutor TALK';

  const controlsDisabled =
    recorder.state === 'REQUESTING_PERMISSION' ||
    recorder.state === 'STOPPING' ||
    status === 'STOPPING' ||
    tutorBusy;

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Text style={styles.title}>Voice Chat</Text>
          <View style={styles.headerRight}>
            <Pressable style={styles.chatBtn} onPress={cycleSttLanguage}>
              <Text style={styles.chatBtnText}>Input: {sttLanguage.toUpperCase()}</Text>
            </Pressable>
            <Pressable
              style={styles.chatBtn}
              onPress={() => {
                setSelectedHistoryId(null);
                setIsTranscriptOpen(true);
              }}
            >
              <Text style={styles.chatBtnText}>Chat</Text>
            </Pressable>
            <Pressable style={styles.chatBtn} onPress={() => setIsHistoryOpen(true)}>
              <Text style={styles.chatBtnText}>History</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.body}>
          {Platform.OS === 'web' && searchBtn.visible && selectedText.trim().length > 0 && (
            <Pressable
              onPress={() => void openWordLookup()}
              style={[
                styles.searchFloatingBtn,
                {
                  left: Math.max(8, Math.min(searchBtn.left, window.innerWidth - 88)),
                  top: Math.max(8, searchBtn.top),
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Search selected phrase"
            >
              <Text style={styles.searchFloatingBtnText}>검색</Text>
            </Pressable>
          )}

          <View style={styles.stage}>
            <View style={styles.counterTop} />
            <View style={styles.clerkWrap}>
              <ClerkPortrait pixelSize={7} />
            </View>

            <View style={styles.moodBadge}>
              <Text style={styles.moodEmoji}>{clerkMood}</Text>
            </View>

            <Pressable
              style={[styles.fairy, tutorMode ? styles.fairyOn : null]}
              onPress={() => setTutorMode((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="Open AI tutor"
            >
              <View style={styles.fairyWingLeft} />
              <View style={styles.fairyBody} />
              <View style={styles.fairyWingRight} />
            </Pressable>

            <View style={styles.nameTag}>
              <Text style={styles.nameTagTitle}>Clerk</Text>
              <Text style={styles.nameTagSub}>Burger Shop</Text>
            </View>
          </View>

          {tutorMode && (
            <View style={styles.tutorInlineCard}>
              <Text style={styles.tutorInlineTitle}>Tutor 모드 (시간 멈춤)</Text>
              <Text style={styles.tutorInlineHint}>지금부터 TALK는 점원이 아니라 튜터에게 질문해요. (단축키: T)</Text>
              <View style={styles.tutorInlineRow}>
                <Pressable
                  style={[styles.tutorInlineBtn, styles.tutorInlineBtnGhost]}
                  onPress={() => setTutorMode(false)}
                >
                  <Text style={styles.tutorInlineBtnText}>끄기</Text>
                </Pressable>
              </View>
            </View>
          )}

          <ScrollView
            ref={(r) => {
              scrollRef.current = r;
            }}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            <MessageBubbles
              messages={messages}
              speakingId={speakingId}
              getDisplayedText={getDisplayedText}
              onReplay={onReplay}
              onUndo={undoFromBubble}
              onToggle={toggleBubbleLanguage}
              onMemo={onMemo}
              memoBusyById={memoBusyById}
              onSelectToken={toggleBubbleToken}
              selectedWordsByMessage={selectedWordsByMessage}
            />
          </ScrollView>

          {!!error && <Text style={styles.errorText}>{error}</Text>}

          <View style={styles.controlsRow}>
            <Pressable
              style={[styles.talkBtn, controlsDisabled ? styles.btnDisabled : null]}
              disabled={controlsDisabled || (recorder.state === 'RECORDING' && recordTarget !== 'clerk')}
              onPress={() => void onPressClerkTalk()}
            >
              <Text style={styles.talkText}>{clerkButtonText}</Text>
              {(recorder.state === 'REQUESTING_PERMISSION' || status === 'TRANSCRIBING' || status === 'THINKING') && (
                <ActivityIndicator style={{ marginTop: 10 }} />
              )}
            </Pressable>

            <Pressable
              style={[styles.tutorBtn, tutorBusy ? styles.btnDisabled : null]}
              disabled={controlsDisabled || (recorder.state === 'RECORDING' && recordTarget !== 'tutor')}
              onPress={() => void onPressTutorTalk()}
            >
              <Text style={styles.tutorBtnText}>{tutorButtonText}</Text>
            </Pressable>
          </View>

          <Text style={styles.hint}>
            {Platform.OS === 'web' ? 'Click TALK → speak → click STOP' : 'Tap TALK to start/stop'}
          </Text>
        </View>

        <Modal
          visible={isWordOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setIsWordOpen(false)}
        >
          <Pressable style={styles.overlay} onPress={() => setIsWordOpen(false)}>
            <Pressable style={styles.wordCard} onPress={() => {}}>
              <View style={styles.wordHeader}>
                <Text style={styles.wordTitle}>Word</Text>
                <Pressable
                  style={styles.wordClose}
                  onPress={() => {
                    setIsWordOpen(false);
                    clearSelection();
                  }}
                >
                  <Text style={styles.wordCloseText}>X</Text>
                </Pressable>
              </View>

              <Text style={styles.wordSelected}>{selectedText || '(none)'}</Text>
              <Text style={styles.wordContext} numberOfLines={2}>
                {selectionContext?.content || ''}
              </Text>

              {wordBusy && <ActivityIndicator style={{ marginTop: 12 }} />}
              {!wordBusy && !!wordResult && <Text style={styles.wordResult}>{wordResult}</Text>}

              <View style={styles.wordFooter}>
                <Pressable
                  style={styles.wordAction}
                  onPress={() => {
                    setIsWordOpen(false);
                    clearSelection();
                  }}
                >
                  <Text style={styles.wordActionText}>닫기</Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal
          visible={isStudyOpen}
          animationType="slide"
          onRequestClose={() => setIsStudyOpen(false)}
          presentationStyle="pageSheet"
        >
          <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
            <View style={styles.modalHeader}>
              <Pressable style={styles.modalCloseBtn} onPress={() => setIsStudyOpen(false)}>
                <Text style={styles.modalCloseText}>Close</Text>
              </Pressable>
              <Text style={[styles.modalTitle, styles.modalTitleCenter]}>Note</Text>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => {
                  setIsStudyOpen(false);
                  navigation.setParams({ ...route.params, reopenNote: true });
                  navigation.navigate('Study', { fromNote: true, encounterId });
                }}
              >
                <Text style={styles.modalCloseText}>Study</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.transcriptBody}>
              <View style={styles.studyTokenWrap}>
                {studyTokens.map((t, idx) => {
                  const isActive = studyActiveWords.has(t.clean.toLowerCase());
                  return (
                    <Pressable
                      key={`study-token-${idx}-${t.clean}`}
                      style={[styles.studyToken, isActive ? styles.studyTokenActive : null]}
                      onPress={() => void doStudyLookup(t.clean)}
                    >
                      <Text style={[styles.studyTokenText, isActive ? styles.studyTokenTextActive : null]}>{t.clean}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.studyCard}>
                <View style={styles.studyHeaderRow}>
                  <Text style={styles.sectionTitleInline}>[전체 문장]</Text>
                  <Pressable onPress={() => setIsFullOpen((v) => !v)}>
                    <Text style={styles.studyToggleText}>{isFullOpen ? '닫기' : '열기'}</Text>
                  </Pressable>
                </View>
                {isFullOpen && (
                  <View style={{ gap: 8 }}>
                    <View style={styles.practiceRow}>
                      <Pressable
                        style={styles.studySpeakBtn}
                        onPress={() => {
                          const full = (studyDisplayText || studySource?.content || '').trim();
                          if (!full) return;
                          void mockSpeak(full);
                        }}
                        accessibilityLabel="전체 문장 듣기"
                        accessibilityRole="button"
                      >
                        <Text style={styles.studySpeakBtnText}>▶</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.studySpeakBtn, studyFullKoBusy ? styles.btnDisabled : null]}
                        disabled={studyFullKoBusy}
                        onPress={() => void doTranslateFull()}
                        accessibilityLabel="전체 문장 번역"
                        accessibilityRole="button"
                      >
                        <Text style={styles.studySpeakBtnText}>번역</Text>
                      </Pressable>
                    </View>
                    {!!studyFullKoBusy && <Text style={styles.busyText}>번역 중...</Text>}
                    {!!studyFullKoError && <Text style={styles.errorText}>{studyFullKoError}</Text>}
                    {!!studyFullKo && <Text style={styles.studyBody}>{studyFullKo}</Text>}
                  </View>
                )}
              </View>

              <View style={styles.studyCard}>
                <View style={styles.studyHeaderRow}>
                  <Text style={styles.sectionTitleInline}>[듣기]</Text>
                  <Pressable onPress={() => setIsListenOpen((v) => !v)}>
                    <Text style={styles.studyToggleText}>{isListenOpen ? '닫기' : '열기'}</Text>
                  </Pressable>
                </View>
                {isListenOpen && (
                  <View style={{ gap: 8 }}>
                    <View style={styles.studyLookupHead}>
                      <Text style={styles.studyBody}>
                        {!selectedSentence ? '토큰을 선택하면 이어서 재생합니다.' : selectedSentence}
                      </Text>
                      <Pressable
                        style={[styles.studySpeakBtn, !selectedSentence ? styles.btnDisabled : null]}
                        disabled={!selectedSentence}
                        onPress={() => {
                          if (!selectedSentence) return;
                          void mockSpeak(selectedSentence);
                        }}
                        accessibilityLabel="선택 이어 듣기"
                        accessibilityRole="button"
                      >
                        <Text style={styles.studySpeakBtnText}>▶</Text>
                      </Pressable>
                    </View>

                    {selectedSegments.length > 1 && (
                      <View style={{ gap: 8, marginTop: 10 }}>
                        <Text style={styles.sectionTitleInline}>연속 구간 별 듣기</Text>
                        {selectedSegments.map((seg) => (
                          <View key={`seg-${seg.id}`} style={styles.studyLookupHead}>
                            <Text style={styles.studyBody}>{seg.text}</Text>
                            <Pressable
                              style={styles.studySpeakBtn}
                              onPress={() => void mockSpeak(seg.text)}
                              accessibilityLabel="구간 듣기"
                              accessibilityRole="button"
                            >
                              <Text style={styles.studySpeakBtnText}>▶</Text>
                            </Pressable>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>

              <View style={styles.studyCard}>
                <View style={styles.studyHeaderRow}>
                  <Text style={styles.sectionTitleInline}>[발음 연습]</Text>
                </View>
                <Text style={styles.studyBody}>단어 토큰을 눌러 연습 대상을 설정하세요.</Text>
                <View style={styles.selectionTokens}>
                  {studySelectedWords.map((w, idx) => (
                    <Pressable
                      key={`practice-word-${idx}`}
                      style={styles.selectionToken}
                      onPress={() => setPracticeTarget(w)}
                    >
                      <Text style={styles.selectionTokenText}>{w}</Text>
                    </Pressable>
                  ))}
                  {studySelectedWords.length === 0 && <Text style={styles.mutedSmall}>선택된 토큰이 없습니다.</Text>}
                </View>

                <Text style={styles.studyBody}>연습 대상: {practiceTarget || '(없음)'}</Text>
                <View style={styles.practiceRow}>
                  <Pressable
                    style={[styles.studySpeakBtn, practiceStatus === 'RECORDING' ? styles.practiceBtnRec : null]}
                    onPress={() => void doPracticeRecord()}
                  >
                    <Text style={styles.studySpeakBtnText}>
                      {practiceStatus === 'RECORDING' ? '■' : '▶'}
                    </Text>
                  </Pressable>
                  <Pressable style={styles.studySpeakBtn} onPress={resetPractice}>
                    <Text style={styles.studySpeakBtnText}>초기화</Text>
                  </Pressable>
                </View>
                {practiceStatus === 'TRANSCRIBING' && <Text style={styles.busyText}>STT 중...</Text>}
                {practiceStatus === 'COACHING' && <Text style={styles.busyText}>코칭 중...</Text>}
                {!!practiceError && <Text style={styles.errorText}>{practiceError}</Text>}

                {practiceAttempts.map((p, idx) => (
                  <Pressable
                    key={p.id}
                    style={styles.practiceAttempt}
                    onPress={() => setPracticeTarget(p.transcript)}
                  >
                    <Text style={styles.studyTerm}>시도 {practiceAttempts.length - idx}</Text>
                    <Text style={styles.studyBody}>내가 말한 것: {p.transcript}</Text>
                    <Text style={styles.studyBody}>코칭: {p.feedback.feedback}</Text>
                    <Text style={styles.studyBody}>팁: {p.feedback.tip}</Text>
                    <Text style={styles.studyExample}>따라 말하기: {p.feedback.mimic}</Text>
                    <Text style={styles.studyBody}>점수: {p.feedback.score}</Text>
                    <Text style={styles.mutedSmall}>탭하면 이 문장으로 연습 대상이 설정됩니다.</Text>
                  </Pressable>
                ))}
                {practiceAttempts.length === 0 && <Text style={styles.mutedSmall}>아직 연습 기록이 없습니다.</Text>}
              </View>

              <View style={styles.studyCard}>
                <View style={styles.studyHeaderRow}>
                  <Text style={styles.sectionTitleInline}>[단어 검색]</Text>
                  <Pressable onPress={() => setIsLookupOpen((v) => !v)}>
                    <Text style={styles.studyToggleText}>{isLookupOpen ? '닫기' : '열기'}</Text>
                  </Pressable>
                </View>
                {isLookupOpen && (
                  <View style={{ gap: 4 }}>
                    {studyLookups.length === 0 && (
                      <Text style={styles.studyBody}>단어를 탭하면 결과가 여기에 쌓입니다.</Text>
                    )}
                    {studyLookups.map((entry) => (
                      <View key={`lookup-${entry.id}`} style={styles.studyLookupItem}>
                        <View style={styles.studyLookupHead}>
                          <Text style={styles.studyTerm}>{entry.word}</Text>
                          <Pressable
                            style={styles.studySpeakBtn}
                            onPress={() => void mockSpeak(entry.word)}
                            accessibilityLabel="발음 듣기"
                            accessibilityRole="button"
                          >
                            <Text style={styles.studySpeakBtnText}>▶</Text>
                          </Pressable>
                        </View>
                        {entry.status === 'BUSY' && <Text style={styles.studyBody}>검색 중...</Text>}
                        {entry.status === 'DONE' && !!entry.result && (
                          <Text style={styles.studyBody}>{entry.result}</Text>
                        )}
                        {entry.status === 'ERROR' && !!entry.error && (
                          <Text style={styles.errorText}>{entry.error}</Text>
                        )}
                      </View>
                    ))}
                  </View>
                )}
              </View>
              {!!studyError && <Text style={styles.errorText}>{studyError}</Text>}

              {!!studyExtract && (
                <View style={{ gap: 14 }}>
                  <View style={{ gap: 8 }}>
                    <Text style={styles.sectionTitleInline}>[단어]</Text>
                    {studyExtract.words.length === 0 && <Text style={styles.emptyTranscript}>—</Text>}
                    {studyExtract.words.map((it) => (
                      <View key={`w-${it.term}`} style={{ gap: 4 }}>
                        <Pressable onPress={() => void doStudyLookup(it.term)}>
                          <Text style={styles.studyTerm}>• {it.term} (중요도 {it.importance}/5)</Text>
                        </Pressable>
                        {!!it.meaningKo && <Text style={styles.studyBody}>{it.meaningKo}</Text>}
                        {!!it.usageKo && <Text style={styles.studyBody}>{it.usageKo}</Text>}
                        {!!it.exampleEn && <Text style={styles.studyExample}>{it.exampleEn}</Text>}
                      </View>
                    ))}
                  </View>

                  <View style={{ gap: 8 }}>
                    <Text style={styles.sectionTitleInline}>[문법/표현]</Text>
                    {studyExtract.grammar.length === 0 && <Text style={styles.emptyTranscript}>—</Text>}
                    {studyExtract.grammar.map((it) => (
                      <View key={`g-${it.term}`} style={{ gap: 4 }}>
                        <Pressable onPress={() => void doStudyLookup(it.term)}>
                          <Text style={styles.studyTerm}>• {it.term} (중요도 {it.importance}/5)</Text>
                        </Pressable>
                        {!!it.meaningKo && <Text style={styles.studyBody}>{it.meaningKo}</Text>}
                        {!!it.usageKo && <Text style={styles.studyBody}>{it.usageKo}</Text>}
                        {!!it.exampleEn && <Text style={styles.studyExample}>{it.exampleEn}</Text>}
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>

        <Modal
          visible={isTranscriptOpen}
          animationType="slide"
          onRequestClose={() => setIsTranscriptOpen(false)}
          presentationStyle="pageSheet"
        >
          <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {selectedHistorySession ? 'Conversation (History)' : 'Conversation'}
              </Text>
              <View style={styles.modalHeaderRight}>
                <Pressable
                  style={[styles.modalActionBtn, isKoreanOn ? styles.modalActionBtnOn : null]}
                  onPress={() => {
                    const next = !isKoreanOn;
                    setIsKoreanOn(next);
                    if (!next) {
                      // Turn off all bubbles.
                      setShowKoreanByKey({});
                    }
                  }}
                >
                  <Text style={styles.modalActionText}>{isKoreanOn ? '전체 한국어' : '전체 한국어'}</Text>
                </Pressable>
                <Pressable style={styles.modalCloseBtn} onPress={() => setIsTranscriptOpen(false)}>
                  <Text style={styles.modalCloseText}>Close</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView contentContainerStyle={styles.transcriptBody}>
              {transcriptMessages.map((m, idx) => {
                const isUser = m.speaker === 'user';
                const BubbleContainer: any = Platform.OS === 'web' ? View : Pressable;
                return (
                  <View
                    // eslint-disable-next-line react/no-array-index-key
                    key={`${m.id}-${idx}`}
                    style={[styles.bubbleRow, isUser ? styles.bubbleRowRight : styles.bubbleRowLeft]}
                  >
                    <BubbleContainer
                      style={[
                        styles.bubble,
                        m.speaker === 'clerk'
                          ? styles.bubbleClerk
                          : m.speaker === 'tutor'
                            ? styles.bubbleTutor
                            : styles.bubbleUser,
                      ]}
                    >
                      {Platform.OS === 'web' && m.channel === 'clerk' && (m.speaker === 'user' || m.speaker === 'clerk') && (
                        <View style={styles.bubbleTopRow}>
                          <View style={{ flex: 1 }} />
                          <Pressable
                            style={styles.toggleInBubbleBtn}
                            onPress={() => toggleBubbleLanguage(m)}
                            accessibilityRole="button"
                            accessibilityLabel="Toggle translation"
                          >
                            <Text style={styles.toggleInBubbleBtnText}>가/A</Text>
                          </Pressable>
                        </View>
                      )}

                      <Text style={[styles.bubbleText, Platform.OS === 'web' ? styles.webSelectableText : null]} selectable>
                        {getDisplayedText(m)}
                      </Text>
                    </BubbleContainer>
                  </View>
                );
              })}

              {transcriptMessages.length === 0 && (
                <Text style={styles.emptyTranscript}>No messages yet.</Text>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>

        <Modal
          visible={isHistoryOpen}
          animationType="slide"
          onRequestClose={() => setIsHistoryOpen(false)}
          presentationStyle="pageSheet"
        >
          <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>History</Text>
              <View style={styles.modalHeaderRight}>
                <Pressable
                  style={styles.modalActionBtn}
                  onPress={() => {
                    void (async () => {
                      try {
                        await clearVoiceChatHistory();
                        setHistorySessions([]);
                        setSelectedHistoryId(null);
                      } catch {
                        // ignore
                      }
                    })();
                  }}
                >
                  <Text style={styles.modalActionText}>Clear</Text>
                </Pressable>
                <Pressable style={styles.modalCloseBtn} onPress={() => setIsHistoryOpen(false)}>
                  <Text style={styles.modalCloseText}>Close</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView contentContainerStyle={styles.historyBody}>
              {historySessions.map((s) => {
                const when = new Date(s.updatedAt).toLocaleString();
                let preview = '';
                for (let i = s.messages.length - 1; i >= 0; i -= 1) {
                  if (s.messages[i].content) {
                    preview = s.messages[i].content;
                    break;
                  }
                }
                const isCurrent = s.id === currentSessionId;

                return (
                  <View key={s.id} style={styles.historyRow}>
                    <Pressable
                      style={styles.historyItem}
                      onPress={() => {
                        setSelectedHistoryId(s.id);
                        setIsHistoryOpen(false);
                        setIsTranscriptOpen(true);
                      }}
                    >
                      <Text style={styles.historyTitle}>{isCurrent ? 'Current chat' : when}</Text>
                      <Text style={styles.historyPreview} numberOfLines={2}>
                        {preview || '(empty)'}
                      </Text>
                      <Text style={styles.historyMeta}>{s.messages.length} messages</Text>
                    </Pressable>

                    {!isCurrent && (
                      <Pressable
                        style={styles.historyDeleteBtn}
                        onPress={() => {
                          void (async () => {
                            try {
                              await deleteVoiceChatHistorySession(s.id);
                              const sessions = await loadVoiceChatHistory();
                              setHistorySessions(sessions);
                              if (selectedHistoryId === s.id) setSelectedHistoryId(null);
                            } catch {
                              // ignore
                            }
                          })();
                        }}
                      >
                        <Text style={styles.historyDeleteText}>Del</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}

              {historySessions.length === 0 && (
                <Text style={styles.emptyTranscript}>No history yet.</Text>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1020' },
  safe: { flex: 1, padding: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  backBtn: {
    width: 60,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#101A35',
  },
  backText: { color: 'white', fontWeight: '900', fontSize: 12 },

  headerRight: { flexDirection: 'row', gap: 8 },

  chatBtn: {
    minWidth: 72,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    backgroundColor: '#101A35',
  },
  chatBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },

  body: { flex: 1, alignItems: 'center', gap: 12 },

  stage: {
    width: '100%',
    maxWidth: 560,
    height: 220,
    borderWidth: 2,
    borderColor: '#2A3C68',
    backgroundColor: '#121A33',
    borderRadius: 16,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 54,
    height: 28,
    backgroundColor: '#1B2A55',
    opacity: 0.9,
  },
  clerkWrap: {
    padding: 8,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#D6E2FF',
    backgroundColor: '#0E1630',
  },
  nameTag: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    borderWidth: 2,
    borderColor: '#D6E2FF',
    backgroundColor: '#0E1630',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  nameTagTitle: { color: 'white', fontSize: 15, fontWeight: '900' },
  nameTagSub: { color: '#B7C0D8', marginTop: 2, fontSize: 12 },

  moodBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#D6E2FF',
    backgroundColor: '#0E1630',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodEmoji: { fontSize: 18 },

  searchFloatingBtn: {
    position: 'absolute',
    zIndex: 9999,
    backgroundColor: '#111827',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#374151',
  },
  searchFloatingBtnText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '700',
  },

  fairy: {
    position: 'absolute',
    right: 22,
    top: 74,
    width: 46,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.9,
  },
  fairyOn: { opacity: 1 },
  fairyBody: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#2ECC71',
    borderWidth: 2,
    borderColor: '#A7F3C5',
  },
  fairyWingLeft: {
    position: 'absolute',
    left: 5,
    width: 14,
    height: 10,
    borderRadius: 10,
    backgroundColor: '#D6E2FF',
    opacity: 0.7,
    transform: [{ rotate: '-20deg' }],
  },
  fairyWingRight: {
    position: 'absolute',
    right: 5,
    width: 14,
    height: 10,
    borderRadius: 10,
    backgroundColor: '#D6E2FF',
    opacity: 0.7,
    transform: [{ rotate: '20deg' }],
  },

  tutorInlineCard: {
    width: '100%',
    maxWidth: 560,
    borderWidth: 2,
    borderColor: '#2ECC71',
    backgroundColor: '#0E1630',
    borderRadius: 16,
    padding: 12,
  },
  tutorInlineTitle: { color: 'white', fontWeight: '900', marginBottom: 8 },
  tutorInlineInput: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: 'white',
    minHeight: 70,
    textAlignVertical: 'top',
  },
  tutorInlineRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 },
  tutorInlineBtn: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#214A2E',
    borderWidth: 1,
    borderColor: '#2ECC71',
  },
  tutorInlineBtnGhost: { backgroundColor: '#101A35', borderColor: '#2A3C68' },
  tutorInlineBtnText: { color: 'white', fontWeight: '900' },
  tutorInlineHint: { color: '#98A4C6', fontSize: 11, fontWeight: '800', marginTop: 10 },

  chatScroll: {
    width: '100%',
    maxWidth: 560,
    flex: 1,
    borderWidth: 1,
    borderColor: '#1E2A4F',
    borderRadius: 16,
    backgroundColor: '#0E1630',
    ...(Platform.OS === 'web'
      ? ({
          touchAction: 'auto',
          overscrollBehavior: 'contain',
        } as any)
      : null),
  },
  chatContent: { paddingHorizontal: 12, paddingVertical: 12, gap: 10 },

  tapHintInline: { color: '#98A4C6', fontSize: 11, fontWeight: '800', marginTop: 8, opacity: 0.75 },

  bubbleTopRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  replayBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#0E1630',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayBtnOn: { borderColor: '#FF6B6B' },
  replayBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },

  memoBtn: {
    marginLeft: 8,
    minWidth: 48,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  memoBtnOn: { opacity: 0.8 },
  memoBtnText: { color: 'white', fontWeight: '900', fontSize: 11 },

  undoInBubbleBtn: {
    marginLeft: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoInBubbleBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },

  toggleInBubbleBtn: {
    marginLeft: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#0E1630',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleInBubbleBtnText: { color: 'white', fontWeight: '900', fontSize: 11 },

  errorText: { color: '#FF6B6B', fontWeight: '800', textAlign: 'center', maxWidth: 560 },

  controlsRow: { width: '100%', maxWidth: 560, flexDirection: 'row', gap: 10 },

  talkBtn: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
  },
  btnDisabled: { opacity: 0.6 },
  talkText: { color: 'white', fontWeight: '900', fontSize: 16 },

  tutorBtn: {
    width: 110,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    backgroundColor: '#1B2A55',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  tutorBtnText: { color: 'white', fontWeight: '900', fontSize: 14 },

  wordBtn: {
    width: 76,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  wordBtnText: { color: 'white', fontWeight: '900', fontSize: 14 },

  hint: { color: '#B7C0D8', fontSize: 12, textAlign: 'center', maxWidth: 560 },

  modalSafe: { flex: 1, backgroundColor: '#0B1020' },
  modalHeader: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#1E2A4F',
  },
  modalHeaderRight: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  modalTitle: { color: 'white', fontSize: 16, fontWeight: '900' },
  modalTitleCenter: { flex: 1, textAlign: 'center' },
  modalCloseBtn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#101A35',
  },
  modalCloseText: { color: 'white', fontWeight: '900', fontSize: 12 },

  modalActionBtn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#18214A',
  },
  modalActionBtnOn: {
    backgroundColor: '#4C6FFF',
    borderColor: '#8AA0FF',
  },
  modalActionText: { color: 'white', fontWeight: '900', fontSize: 12 },

  transcriptBody: { paddingHorizontal: 14, paddingVertical: 16, gap: 10 },
  emptyTranscript: { color: '#B7C0D8', textAlign: 'center', marginTop: 30 },

  sectionTitleInline: { color: 'white', fontWeight: '900', fontSize: 13 },
  studyTerm: { color: '#D6E2FF', fontWeight: '900', fontSize: 13 },
  studyBody: { color: 'white', fontSize: 12, lineHeight: 16 },
  studyExample: { color: '#B7C0D8', fontSize: 12, lineHeight: 16, fontStyle: 'italic' },
  studyCard: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#0E1630',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  studyHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  studyToggleText: { color: '#8AA0FF', fontWeight: '800', fontSize: 12 },
  studyTokenWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6, columnGap: 0, rowGap: 1 },
  studyToken: {
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: '#101A35',
    borderRadius: 4,
    paddingVertical: 1,
    paddingHorizontal: 3,
    marginRight: 0,
    marginBottom: 0,
  },
  studyTokenActive: {
    backgroundColor: 'rgba(255, 249, 0, 0.7)',
    borderColor: 'transparent',
  },
  studyTokenTextActive: { color: '#0B1020' },
  studyTokenText: { color: '#E6EAF5', fontWeight: '900', fontSize: 13 },
  studyLookupRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  studyLookupInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#101A35',
  },
  studyLookupItem: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    padding: 10,
    gap: 6,
    marginTop: 8,
    backgroundColor: '#0B142A',
  },
  studyLookupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  studySpeakBtn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#101A35',
  },
  studySpeakBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },
  studyLookupText: { color: '#E6EAF5', fontSize: 12 },
  selectionTokens: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectionToken: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#18214A',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  selectionTokenText: { color: '#E6EAF5', fontWeight: '900', fontSize: 13 },
  mutedSmall: { color: '#98A4C6', fontSize: 11 },
  practiceRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  practiceBtnRec: { backgroundColor: '#ff5c5c' },
  practiceAttempt: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 10,
    gap: 4,
    backgroundColor: '#0B142A',
  },

  historyBody: { paddingHorizontal: 14, paddingVertical: 16, gap: 10 },
  historyRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  historyItem: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    borderRadius: 14,
    padding: 12,
  },
  historyTitle: { color: 'white', fontWeight: '900', fontSize: 13, marginBottom: 6 },
  historyPreview: { color: '#D6E2FF', fontSize: 13, lineHeight: 18 },
  historyMeta: { color: '#98A4C6', fontSize: 11, marginTop: 8, fontWeight: '800' },
  historyDeleteBtn: {
    width: 44,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#231628',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyDeleteText: { color: '#FFB3C1', fontWeight: '900' },
  busyText: { color: '#A5B4E0', fontSize: 12 },

  bubbleRow: { width: '100%', flexDirection: 'row' },
  bubbleRowLeft: { justifyContent: 'flex-start' },
  bubbleRowRight: { justifyContent: 'flex-end' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 2,
    backgroundColor: '#101A35',
  },
  bubbleClerk: { borderColor: '#FF8A3D', borderTopLeftRadius: 6 },
  bubbleUser: { borderColor: '#FFFFFF', borderTopRightRadius: 6 },
  bubbleTutor: { borderColor: '#2ECC71', borderTopLeftRadius: 6 },
  bubbleText: { color: 'white', fontSize: 14, lineHeight: 20 },
  bubbleTokenWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 0, marginTop: 2 },
  bubbleToken: {
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: '#101A35',
    borderRadius: 4,
    paddingVertical: 1,
    paddingHorizontal: 3,
    marginRight: 0,
    marginBottom: 1,
  },
  bubbleTokenActive: { backgroundColor: 'rgba(255, 249, 0, 0.7)', borderColor: 'transparent' },
  bubbleTokenText: { color: '#E6EAF5', fontWeight: '900', fontSize: 13 },
  bubbleTokenTextActive: { color: '#0B1020' },

  // Web-only selection helpers (RN-web can default to user-select: none on containers).
  webSelectableText: ({ userSelect: 'text', WebkitUserSelect: 'text', msUserSelect: 'text' } as any),
  webSelectableContainer: ({ userSelect: 'text', WebkitUserSelect: 'text', msUserSelect: 'text' } as any),

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', padding: 18, justifyContent: 'center' },
  wordCard: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#0B1020',
    borderRadius: 16,
    padding: 14,
  },
  wordHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordTitle: { color: 'white', fontSize: 16, fontWeight: '900' },
  wordClose: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#101A35',
  },
  wordCloseText: { color: 'white', fontWeight: '900' },
  wordSelected: { color: 'white', fontWeight: '900', marginTop: 10, fontSize: 15 },
  wordContext: { color: '#B7C0D8', marginTop: 8, fontSize: 12, lineHeight: 18 },
  wordResult: { color: 'white', marginTop: 12, fontSize: 13, lineHeight: 18 },
  wordFooter: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12 },
  wordAction: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#101A35',
  },
  wordActionText: { color: 'white', fontWeight: '900' },
});
