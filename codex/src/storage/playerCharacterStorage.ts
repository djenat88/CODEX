import AsyncStorage from '@react-native-async-storage/async-storage';

export type PlayerCharacterData = {
  hair: string;
  skin: string;
  shirt: string;
  pants: string;
  shoes: string;
  eyes: string;
};

export const PLAYER_CHARACTER_SIZE = 16;

const STORAGE_KEY = 'codex.playerCharacter.v1';

export const PLAYER_COLOR_OPTIONS = {
  hair: ['#2B1B12', '#3B2A1A', '#6B4423', '#C28C58', '#1B1B1B', '#6A2E2E'],
  skin: ['#F7D9C4', '#F2C7A2', '#DFAE88', '#C48A64', '#9A6846'],
  shirt: ['#4C6FFF', '#34C759', '#FF9500', '#AF52DE', '#FF3B30', '#FFFFFF'],
  pants: ['#2B3B55', '#1B1B1B', '#3D4F73', '#4B3A2B', '#2D5B4A'],
  shoes: ['#1B1B1B', '#2E2E2E', '#5C3B2E', '#0F274A'],
  eyes: ['#FFFFFF', '#DDE6FF', '#F4F7FF'],
} as const;

export const DEFAULT_PLAYER_CHARACTER: PlayerCharacterData = {
  hair: '#3B2A1A',
  skin: '#F2C7A2',
  shirt: '#4C6FFF',
  pants: '#2B3B55',
  shoes: '#1B1B1B',
  eyes: '#FFFFFF',
};

const PLAYER_TEMPLATE_16 = [
  '.......OO.......',
  '......OHHO......',
  '.....OHHHHO.....',
  '.....OHSSHO.....',
  '.....OHEEHO.....',
  '.....OSSSSO.....',
  '....OOCCCCOO....',
  '...OCCCCCCCCO...',
  '...OCCCCCCCCO...',
  '...OCCPPPPCCO...',
  '...OCPPPPPPCO...',
  '..OOOPPPPPPOOO..',
  '..OOOPP..PPOOO..',
  '...OOKK..KKOO...',
  '...OOK....KOO...',
  '....OO....OO....',
] as const;

export function getPlayerDotPalette(data: PlayerCharacterData): readonly string[] {
  return ['#141414', data.hair, data.skin, data.shirt, data.pants, data.shoes, data.eyes];
}

export function buildPlayerCharacterPixels(size: number = PLAYER_CHARACTER_SIZE): string {
  if (size !== PLAYER_CHARACTER_SIZE) return '0'.repeat(size * size);

  const map: Record<string, string> = {
    O: '1',
    H: '2',
    S: '3',
    C: '4',
    P: '5',
    K: '6',
    E: '7',
    '.': '0',
  };

  let out = '';
  for (let y = 0; y < PLAYER_TEMPLATE_16.length; y++) {
    const row = PLAYER_TEMPLATE_16[y];
    for (let x = 0; x < row.length; x++) {
      out += map[row[x] ?? '.'] ?? '0';
    }
  }
  return out;
}

function isValid(data: any): data is PlayerCharacterData {
  return (
    data &&
    typeof data.hair === 'string' &&
    typeof data.skin === 'string' &&
    typeof data.shirt === 'string' &&
    typeof data.pants === 'string' &&
    typeof data.shoes === 'string' &&
    typeof data.eyes === 'string'
  );
}

export async function loadPlayerCharacter(): Promise<PlayerCharacterData> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return DEFAULT_PLAYER_CHARACTER;
  try {
    const parsed = JSON.parse(raw);
    if (isValid(parsed)) return parsed;
    return DEFAULT_PLAYER_CHARACTER;
  } catch {
    return DEFAULT_PLAYER_CHARACTER;
  }
}

export async function savePlayerCharacter(data: PlayerCharacterData): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export async function resetPlayerCharacter(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
