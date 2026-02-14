import AsyncStorage from '@react-native-async-storage/async-storage';

import type { VoiceChatMessage } from '../services/openai/voiceChat';

export type VoiceChatTimelineMessage = {
  id: string;
  channel: 'clerk' | 'tutor';
  speaker: 'user' | 'clerk' | 'tutor';
  content: string;
  createdAt: number;
};

export type VoiceChatHistorySession = {
  id: string;
  createdAt: number;
  updatedAt: number;
  // v2+: timeline messages (clerk/user/tutor). v1: VoiceChatMessage[] (role=user|assistant)
  messages: Array<VoiceChatTimelineMessage | VoiceChatMessage>;
};

export type VoiceChatHistoryMeta = {
  id: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  lastUserText?: string | null;
  lastAssistantText?: string | null;
};

const KEY = 'codex.voicechat.history.v1';
const MAX_SESSIONS = 50;

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function loadVoiceChatHistory(): Promise<VoiceChatHistorySession[]> {
  const raw = await AsyncStorage.getItem(KEY);
  const parsed = safeJsonParse<VoiceChatHistorySession[]>(raw);
  if (!parsed) return [];

  const normalized = parsed
    .filter((s) => !!s && typeof s.id === 'string' && Array.isArray((s as any).messages))
    .map((s) => {
      const msgs = (s as any).messages as Array<any>;
      const now = Date.now();
      const timeline: VoiceChatTimelineMessage[] = msgs
        .map((m, idx) => {
          // v2 format
          if (m && typeof m === 'object' && typeof m.speaker === 'string') {
            return {
              id: String(m.id ?? `${s.id}-${idx}`),
              channel: m.channel === 'tutor' ? 'tutor' : 'clerk',
              speaker: m.speaker === 'tutor' ? 'tutor' : m.speaker === 'clerk' ? 'clerk' : 'user',
              content: String(m.content ?? ''),
              createdAt: typeof m.createdAt === 'number' ? m.createdAt : now,
            } satisfies VoiceChatTimelineMessage;
          }

          // v1 format: role=user|assistant
          const role = m?.role as string | undefined;
          const content = String(m?.content ?? '');
          return {
            id: `${s.id}-${idx}`,
            channel: 'clerk',
            speaker: role === 'assistant' ? 'clerk' : 'user',
            content,
            createdAt: now,
          } satisfies VoiceChatTimelineMessage;
        })
        .filter((m) => typeof m.content === 'string');

      return {
        id: s.id,
        createdAt: s.createdAt ?? now,
        updatedAt: s.updatedAt ?? now,
        messages: timeline,
      } as VoiceChatHistorySession;
    })
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  return normalized;
}

export async function listVoiceChatHistoryMetas(): Promise<VoiceChatHistoryMeta[]> {
  const sessions = await loadVoiceChatHistory();
  return sessions.map((s) => {
    let lastUserText: string | null = null;
    let lastAssistantText: string | null = null;

    for (let i = s.messages.length - 1; i >= 0; i -= 1) {
      const m: any = s.messages[i];
      const speaker = m?.speaker ?? (m?.role === 'assistant' ? 'clerk' : 'user');
      const content = String(m?.content ?? '');
      if (!lastUserText && speaker === 'user') lastUserText = content;
      if (!lastAssistantText && speaker === 'clerk') lastAssistantText = content;
      if (lastUserText && lastAssistantText) break;
    }

    return {
      id: s.id,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      messageCount: s.messages.length,
      lastUserText,
      lastAssistantText,
    };
  });
}

export async function upsertVoiceChatHistorySession(session: VoiceChatHistorySession): Promise<void> {
  const sessions = await loadVoiceChatHistory();
  const idx = sessions.findIndex((s) => s.id === session.id);

  const normalized: VoiceChatHistorySession = {
    id: session.id,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messages: session.messages,
  };

  if (idx >= 0) {
    sessions[idx] = normalized;
  } else {
    sessions.push(normalized);
  }

  sessions.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const trimmed = sessions.slice(0, MAX_SESSIONS);

  await AsyncStorage.setItem(KEY, JSON.stringify(trimmed));
}

export async function deleteVoiceChatHistorySession(id: string): Promise<void> {
  const sessions = await loadVoiceChatHistory();
  const next = sessions.filter((s) => s.id !== id);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function clearVoiceChatHistory(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
