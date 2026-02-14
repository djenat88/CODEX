import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'codex.user.activeId.v1';

export async function getActiveUserId(): Promise<string> {
  const raw = await AsyncStorage.getItem(KEY);
  const v = (raw ?? '').trim();
  if (v) return v;
  await AsyncStorage.setItem(KEY, 'local');
  return 'local';
}

export async function setActiveUserId(userId: string): Promise<void> {
  const v = userId.trim() || 'local';
  await AsyncStorage.setItem(KEY, v);
}
