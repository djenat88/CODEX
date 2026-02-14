import AsyncStorage from '@react-native-async-storage/async-storage';

export type StudySelection = {
  messageId: string;
  messageCreatedAt: number;
  sourceText: string;
  tokens: string[];
  encounterId?: string;
  encounterTitle?: string;
};

const KEY_PREFIX = 'codex.studySelections.v1:';
const MAX_ENTRIES = 500;

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function uniqLower(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of arr) {
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  return out;
}

export async function loadStudySelections(userId: string): Promise<StudySelection[]> {
  const raw = await AsyncStorage.getItem(`${KEY_PREFIX}${userId}`);
  const parsed = safeParse<StudySelection[]>(raw);
  if (!parsed) return [];
  return parsed
    .filter((e) => e && typeof e.messageId === 'string' && Array.isArray(e.tokens))
    .map((e) => ({
      ...e,
      messageCreatedAt: typeof e.messageCreatedAt === 'number' ? e.messageCreatedAt : Date.now(),
      sourceText: typeof e.sourceText === 'string' ? e.sourceText : '',
      tokens: Array.isArray(e.tokens) ? e.tokens : [],
      encounterId: typeof e.encounterId === 'string' ? e.encounterId : undefined,
      encounterTitle: typeof e.encounterTitle === 'string' ? e.encounterTitle : undefined,
    }))
    .sort((a, b) => a.messageCreatedAt - b.messageCreatedAt);
}

export async function upsertStudySelection(userId: string, entry: StudySelection): Promise<void> {
  const existing = await loadStudySelections(userId);
  const filtered = existing.filter((e) => e.messageId !== entry.messageId);
  const tokens = uniqLower(entry.tokens);
  if (tokens.length === 0) {
    await AsyncStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(filtered));
    return;
  }
  const next: StudySelection[] = [{ ...entry, tokens }, ...filtered];
  // Keep oldest order by createdAt ascending after upsert
  const sorted = next.sort((a, b) => a.messageCreatedAt - b.messageCreatedAt).slice(-MAX_ENTRIES);
  await AsyncStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(sorted));
}

export async function clearStudySelections(userId: string): Promise<void> {
  await AsyncStorage.removeItem(`${KEY_PREFIX}${userId}`);
}
