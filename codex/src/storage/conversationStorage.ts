import AsyncStorage from '@react-native-async-storage/async-storage';

import type { TutorCard } from '../hooks/useTurnConversation';
import type { TurnCard } from '../types/turn';

export type SavedConversation = {
  encounterId: string;
  savedAt: number;
  turns: TurnCard[];
  tutorCards: TutorCard[];
  tutorMessages?: StoredTutorMessage[];
  turnTimestamps?: Record<number, number>;
};

export type StoredTutorMessage = {
  id: number;
  userText: string;
  tutorText?: string;
  tutorEnglish?: string;
  state: 'THINKING' | 'DONE' | 'ERROR';
  error?: string;
  createdAt: number;
};

export type ConversationMeta = {
  encounterId: string;
  npcId?: string;
  conversationId: string;
  savedAt: number;
  turnCount: number;
  lastPlayerText?: string | null;
  lastNpcText?: string | null;
};

function keyV1(encounterId: string, npcId?: string) {
  return npcId ? `codex.conversation.v1.${encounterId}.${npcId}` : `codex.conversation.v1.${encounterId}`;
}

function keyV2(encounterId: string, conversationId: string, npcId?: string) {
  return npcId
    ? `codex.conversation.v2.${encounterId}.${npcId}.${conversationId}`
    : `codex.conversation.v2.${encounterId}.${conversationId}`;
}

function isConversationKey(k: string) {
  return k.startsWith('codex.conversation.v1.') || k.startsWith('codex.conversation.v2.');
}

function idsFromKey(k: string): { encounterId: string; npcId?: string; conversationId: string } {
  if (k.startsWith('codex.conversation.v2.')) {
    const trimmed = k.replace('codex.conversation.v2.', '');
    const parts = trimmed.split('.');
    // v2 formats:
    // - encounterId.conversationId
    // - encounterId.npcId.conversationId
    if (parts.length >= 3) {
      const conversationId = parts.pop()!;
      const npcId = parts.pop()!;
      const encounterId = parts.join('.');
      return { encounterId, npcId, conversationId };
    }
    if (parts.length === 2) {
      const conversationId = parts.pop()!;
      const encounterId = parts.join('.');
      return { encounterId, conversationId };
    }
    return { encounterId: trimmed, conversationId: 'legacy' };
  }

  const trimmed = k.replace('codex.conversation.v1.', '');
  const parts = trimmed.split('.');
  if (parts.length >= 2) {
    const npcId = parts.pop();
    const encounterId = parts.join('.');
    return { encounterId, npcId, conversationId: 'legacy' };
  }
  return { encounterId: trimmed, conversationId: 'legacy' };
}

async function loadV1(encounterId: string, npcId?: string): Promise<SavedConversation | null> {
  const raw = await AsyncStorage.getItem(keyV1(encounterId, npcId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SavedConversation;
  } catch {
    return null;
  }
}

async function loadV2(encounterId: string, conversationId: string, npcId?: string): Promise<SavedConversation | null> {
  const raw = await AsyncStorage.getItem(keyV2(encounterId, conversationId, npcId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SavedConversation;
  } catch {
    return null;
  }
}

async function listV2KeysFor(encounterId: string, npcId?: string): Promise<string[]> {
  const keys = await AsyncStorage.getAllKeys();
  const prefix = npcId
    ? `codex.conversation.v2.${encounterId}.${npcId}.`
    : `codex.conversation.v2.${encounterId}.`;
  return keys.filter((k) => k.startsWith(prefix));
}

export async function loadConversation(
  encounterId: string,
  npcId?: string,
  conversationId?: string
): Promise<SavedConversation | null> {
  // Explicit conversation requested
  if (conversationId) {
    if (conversationId === 'legacy') return await loadV1(encounterId, npcId);
    return await loadV2(encounterId, conversationId, npcId);
  }

  // Legacy behavior (best-effort): load newest v2 for this encounter/npc; else fallback to v1.
  try {
    const v2Keys = await listV2KeysFor(encounterId, npcId);
    if (v2Keys.length > 0) {
      const entries = await AsyncStorage.multiGet(v2Keys);
      const parsed: SavedConversation[] = [];
      for (const [, raw] of entries) {
        if (!raw) continue;
        try {
          parsed.push(JSON.parse(raw) as SavedConversation);
        } catch {
          // ignore
        }
      }
      if (parsed.length > 0) {
        parsed.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
        return parsed[0];
      }
    }
  } catch {
    // ignore and fallback
  }

  return await loadV1(encounterId, npcId);
}

export async function saveConversation(
  encounterId: string,
  data: Omit<SavedConversation, 'encounterId' | 'savedAt'>,
  npcId?: string,
  conversationId?: string
): Promise<void> {
  const payload: SavedConversation = {
    encounterId,
    savedAt: Date.now(),
    turns: data.turns,
    tutorCards: data.tutorCards,
    tutorMessages: data.tutorMessages,
    turnTimestamps: data.turnTimestamps,
  };
  // v2 (session-based) when conversationId is provided; otherwise keep legacy v1 behavior.
  if (conversationId) {
    await AsyncStorage.setItem(keyV2(encounterId, conversationId, npcId), JSON.stringify(payload));
  } else {
    await AsyncStorage.setItem(keyV1(encounterId, npcId), JSON.stringify(payload));
  }
}

export async function clearConversation(
  encounterId: string,
  npcId?: string,
  conversationId?: string
): Promise<void> {
  if (conversationId) {
    if (conversationId === 'legacy') {
      await AsyncStorage.removeItem(keyV1(encounterId, npcId));
    } else {
      await AsyncStorage.removeItem(keyV2(encounterId, conversationId, npcId));
    }
    return;
  }

  // Legacy behavior: clear only the v1 key.
  await AsyncStorage.removeItem(keyV1(encounterId, npcId));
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
      const { encounterId, npcId, conversationId } = idsFromKey(k);
      metas.push({
        encounterId: parsed.encounterId || encounterId,
        npcId,
        conversationId,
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
