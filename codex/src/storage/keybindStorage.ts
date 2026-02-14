import AsyncStorage from '@react-native-async-storage/async-storage';

export type ActionId =
  | 'MOVE_UP'
  | 'MOVE_DOWN'
  | 'MOVE_LEFT'
  | 'MOVE_RIGHT'
  | 'TALK_PLAYER_FIRST'
  | 'TALK_NPC_FIRST'
  | 'PTT'
  | 'TOGGLE_SCROLL';

export type Keybinds = Record<ActionId, string>; // KeyboardEvent.code

const KEY = 'codex.keybinds.v2';

export const DEFAULT_KEYBINDS: Keybinds = {
  MOVE_UP: 'KeyW',
  MOVE_DOWN: 'KeyS',
  MOVE_LEFT: 'KeyA',
  MOVE_RIGHT: 'KeyD',
  TALK_PLAYER_FIRST: 'Space',
  TALK_NPC_FIRST: 'Backquote',
  PTT: 'Space',
  TOGGLE_SCROLL: 'KeyF',
};

export async function loadKeybinds(): Promise<Keybinds> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return DEFAULT_KEYBINDS;

  try {
    const parsed = JSON.parse(raw) as Partial<Keybinds>;
    return {
      ...DEFAULT_KEYBINDS,
      ...parsed,
    };
  } catch {
    return DEFAULT_KEYBINDS;
  }
}

export async function saveKeybinds(keybinds: Keybinds): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(keybinds));
}

export async function resetKeybinds(): Promise<Keybinds> {
  await saveKeybinds(DEFAULT_KEYBINDS);
  return DEFAULT_KEYBINDS;
}
