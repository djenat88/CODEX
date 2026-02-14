import AsyncStorage from '@react-native-async-storage/async-storage';

export type GameScenarioRecord = {
  id: string;
  title: string;
  topic: string;
  npcName: string;
  npcRole: string;
  sceneId: string;
  encounterId: string;
  startX: number;
  startY: number;
  createdAt: number;
};

const KEY = 'codex.game.scenario.list.v1';
const MAX_ITEMS = 50;

export async function listScenarioRecords(): Promise<GameScenarioRecord[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as GameScenarioRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function addScenarioRecord(record: GameScenarioRecord): Promise<void> {
  const list = await listScenarioRecords();
  const next = [record, ...list.filter((r) => r.id !== record.id)].slice(0, MAX_ITEMS);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function removeScenarioRecord(id: string): Promise<void> {
  const list = await listScenarioRecords();
  const next = list.filter((r) => r.id !== id);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function clearScenarioRecords(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
