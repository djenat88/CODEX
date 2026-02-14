import AsyncStorage from '@react-native-async-storage/async-storage';

import type { StudyNoteExtract } from '../services/openai/studyNotes';

export type StudyNote = {
  id: string;
  userId: string;
  createdAt: number;
  dateKey: string; // YYYY-MM-DD (local)
  sourceMessageId: string;
  sourceText: string;
  channel: 'clerk' | 'tutor';
  speaker: 'user' | 'clerk' | 'tutor';
  extract: StudyNoteExtract;
};

const KEY_PREFIX = 'codex.studyNotes.v1:';
const MAX_NOTES = 200;

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function loadStudyNotes(userId: string): Promise<StudyNote[]> {
  const raw = await AsyncStorage.getItem(`${KEY_PREFIX}${userId}`);
  const parsed = safeJsonParse<StudyNote[]>(raw);
  if (!parsed) return [];

  return parsed
    .filter((n) => n && typeof (n as any).id === 'string')
    .map((n) => ({
      ...n,
      userId,
      createdAt: typeof (n as any).createdAt === 'number' ? (n as any).createdAt : Date.now(),
      dateKey: typeof (n as any).dateKey === 'string' ? (n as any).dateKey : toDateKey((n as any).createdAt ?? Date.now()),
    }))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function addStudyNote(userId: string, note: Omit<StudyNote, 'userId' | 'dateKey'>): Promise<void> {
  const now = typeof note.createdAt === 'number' ? note.createdAt : Date.now();
  const normalized: StudyNote = {
    ...note,
    userId,
    createdAt: now,
    dateKey: toDateKey(now),
  };

  const existing = await loadStudyNotes(userId);
  const next = [normalized, ...existing].slice(0, MAX_NOTES);
  await AsyncStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(next));
}

export async function deleteStudyNote(userId: string, id: string): Promise<void> {
  const existing = await loadStudyNotes(userId);
  const next = existing.filter((n) => n.id !== id);
  await AsyncStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(next));
}

export async function clearStudyNotes(userId: string): Promise<void> {
  await AsyncStorage.removeItem(`${KEY_PREFIX}${userId}`);
}
