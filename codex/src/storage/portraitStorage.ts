import AsyncStorage from '@react-native-async-storage/async-storage';

export type PortraitId = 'BURGER_CLERK';

export const PORTRAIT_SIZE = 32;

const DEFAULT_CLERK_ART = `
. . . . . . . R R R R R R R R R R R R R R . . . . . . . . . .
. . . . . R R R R R R R R R R R R R R R R R R . . . . . . . .
. . . . R R R R R R R R R R R R R R R R R R R R . . . . . . .
. . . R R R R R R R R R R R R R R R R R R R R R R . . . . . .
. . . R R R R R R R R R R R R R R R R R R R R R X . . . . . .
. . R R R R R R R R R R R R R R R R R R R R R R X X . . . . .
. . R R R S S S S S S S S S S S S S S S S S S B X X . . . . .
. . R R S S S B B B S S S S S S B B B S S S S B X X . . . . .
. . . S S S B X X W B S S S S B X X W B S S S B X X . . . . .
. . . S S S B X W W B S S S S B X W W B S S S B X X . . . . .
. . . S S S B X X X B S S S S B X X X B S S S S X X . . . . .
. . . S S S S B B B S S S S S S B B B S S S S S X . . . . . .
. . . S S S S S S S S S X X S S S S S S S S S S X . . . . . .
. . . . S S S S S S S S S S S S S S S S S S S S . . . . . . .
. . . . . S S S S S S S S S S S S S S S S . . . . . . . . . .
. . . R R S S S S S X X X X X X S S S S S R R . . . . . . . .
. . R R R R R S S S X R R R R X S S S R R R R R . . . . . . .
. R R R R R R R S S X R R R R X S S R R R R R R R . . . . . .
R R R R R R R R R X X A A A A X X R R R R R R R R R . . . . .
R R R R R R R R R X A A A A A A X R R R R R R R R R . . . . .
R R R R R R R R R X A A A A A A X R R R R R R R R R . . . . .
R R R R R R R R R X A A A A A A X R R R R R R R R R . . . . .
`;

export type PortraitData = {
  size: number; // currently fixed at PORTRAIT_SIZE
  pixels: string; // length = size*size, each char: '0'..'7'
};

const KEY_PREFIX = 'codex.portrait.v1.';

export function createBlankPortrait(size: number = PORTRAIT_SIZE): PortraitData {
  return { size, pixels: '0'.repeat(size * size) };
}

function isValidPortraitData(data: any): data is PortraitData {
  return (
    data &&
    typeof data.size === 'number' &&
    typeof data.pixels === 'string' &&
    data.pixels.length === data.size * data.size
  );
}

function downsamplePixels(pixels: string, fromSize: number, toSize: number): string {
  // Nearest-neighbor resample.
  if (pixels.length !== fromSize * fromSize) return '0'.repeat(toSize * toSize);

  let out = '';
  for (let y = 0; y < toSize; y++) {
    const srcY = Math.floor((y * fromSize) / toSize);
    for (let x = 0; x < toSize; x++) {
      const srcX = Math.floor((x * fromSize) / toSize);
      const srcIdx = srcY * fromSize + srcX;
      out += pixels[srcIdx] ?? '0';
    }
  }
  return out;
}

function parseTokenArtToPixels(text: string, size: number): string {
  // Tokens are space-separated, e.g. "." "R" "S".
  // Map: '.' -> transparent (0). Others -> 1..7.
  const map: Record<string, string> = {
    R: '1',
    S: '2',
    B: '3',
    X: '4',
    W: '5',
    A: '6',
  };

  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  let out = '';
  for (let y = 0; y < size; y++) {
    const tokens = (lines[y] ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    for (let x = 0; x < size; x++) {
      const token = tokens[x] ?? '.';
      const ch = token[0] ?? '.';
      out += ch === '.' ? '0' : map[ch] ?? '0';
    }
  }
  return out;
}

function createDefaultPortrait(id: PortraitId): PortraitData {
  if (id === 'BURGER_CLERK') {
    return { size: PORTRAIT_SIZE, pixels: parseTokenArtToPixels(DEFAULT_CLERK_ART, PORTRAIT_SIZE) };
  }
  return createBlankPortrait(PORTRAIT_SIZE);
}

export async function loadPortrait(id: PortraitId): Promise<PortraitData | null> {
  const raw = await AsyncStorage.getItem(KEY_PREFIX + id);
  if (!raw) return createDefaultPortrait(id);

  try {
    const parsed = JSON.parse(raw);
    if (!isValidPortraitData(parsed)) return null;

    // Ensure only '0'..'7'
    if (/[^0-7]/.test(parsed.pixels)) return null;

    // Support migrating older saves to the current PORTRAIT_SIZE.
    if (parsed.size === PORTRAIT_SIZE) return parsed;

    if (parsed.size === 64 || parsed.size === 16) {
      const migrated: PortraitData = {
        size: PORTRAIT_SIZE,
        pixels: downsamplePixels(parsed.pixels, parsed.size, PORTRAIT_SIZE),
      };
      // Best-effort: persist the migrated version.
      void savePortrait(id, migrated);
      return migrated;
    }

    // Only allow supported sizes for now.
    return null;
  } catch {
    return null;
  }
}

export async function savePortrait(id: PortraitId, data: PortraitData): Promise<void> {
  await AsyncStorage.setItem(KEY_PREFIX + id, JSON.stringify(data));
}

export async function clearPortrait(id: PortraitId): Promise<void> {
  await AsyncStorage.removeItem(KEY_PREFIX + id);
}
