import AsyncStorage from '@react-native-async-storage/async-storage';

import type { TutorCard } from '../hooks/useTurnConversation';
import type { TurnCard } from '../types/turn';

export type SavedConversation = {
  encounterId: string;
  savedAt: number;
  turns: TurnCard[];
  tutorCards: TutorCard[];
};

export type ConversationMeta = {
  encounterId: string;
  savedAt: number;
  turnCount: number;
  lastPlayerText?: string | null;
  lastNpcText?: string | null;
};

function key(encounterId: string) {
  return `codex.conversation.v1.${encounterId}`;
}

function isConversationKey(k: string) {
  return k.startsWith('codex.conversation.v1.');
}

function encounterIdFromKey(k: string) {
  return k.replace('codex.conversation.v1.', '');
}

export async function loadConversation(encounterId: string): Promise<SavedConversation | null> {
  const raw = await AsyncStorage.getItem(key(encounterId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SavedConversation;
  } catch {
    return null;
  }
}

export async function saveConversation(encounterId: string, data: Omit<SavedConversation, 'encounterId' | 'savedAt'>): Promise<void> {
  const payload: SavedConversation = {
    encounterId,
    savedAt: Date.now(),
    turns: data.turns,
    tutorCards: data.tutorCards,
  };
  await AsyncStorage.setItem(key(encounterId), JSON.stringify(payload));
}

export async function clearConversation(encounterId: string): Promise<void> {
  await AsyncStorage.removeItem(key(encounterId));
}

export async function listConversationMetas(): Promise<ConversationMeta[]> {
  const keys = await AsyncStorage.getAllKeys();
  const convoKeys = keys.filter(isConversationKey);
  if (convoKeys.length === 0) return [];

  const entries = await AsyncStorage.multiGet(convoKeys);
  const metas: ConversationMeta[] = [];

  for (const [k, raw] of entries) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as SavedConversation;
      const last = parsed.turns[parsed.turns.length - 1];
      metas.push({
        encounterId: parsed.encounterId || encounterIdFromKey(k),
        savedAt: parsed.savedAt,
        turnCount: parsed.turns.length,
        lastPlayerText: last?.playerTranscript ?? null,
        lastNpcText: last?.npcText ?? null,
      });
    } catch {
      // ignore
    }
  }

  metas.sort((a, b) => b.savedAt - a.savedAt);
  return metas;
}

export async function clearAllConversations(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const convoKeys = keys.filter(isConversationKey);
  if (convoKeys.length === 0) return;
  await AsyncStorage.multiRemove(convoKeys);
}
