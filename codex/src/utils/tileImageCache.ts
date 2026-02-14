type CacheKey = string;

const cache = new Map<CacheKey, string>();

// 캐시 버전 (색상 팔레트 변경 시 증가)
const CACHE_VERSION = 'v2-pokemon-style';

export function clearTileCache() {
  cache.clear();
}

export function getTileDataUrl(params: {
  tileId: number;
  pixels: string;
  palette: string[];
}): string | null {
  if (typeof document === 'undefined') return null;
  if (!params.pixels || params.pixels.length < 256) return null;

  // IMPORTANT: include full pixels in cache key.
  // Auto-tiling (e.g. dirt path) can differ only in the middle/bottom rows,
  // so using a short prefix causes collisions and makes tiles look "all the same".
  const key = `${CACHE_VERSION}-${params.tileId}-${hashString(params.palette.join('|'))}-${hashString(params.pixels)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(16, 16);
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const i = y * 16 + x;
      const token = params.pixels[i] ?? '0';
      const idx = Math.max(0, Math.min(9, token.charCodeAt(0) - 48));
      const color = params.palette[idx - 1] ?? 'transparent';
      const rgba = parseColor(color);
      const p = i * 4;
      img.data[p] = rgba[0];
      img.data[p + 1] = rgba[1];
      img.data[p + 2] = rgba[2];
      img.data[p + 3] = rgba[3];
    }
  }
  ctx.putImageData(img, 0, 0);

  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

function hashString(s: string): string {
  // FNV-1a 32-bit (fast, good enough for cache keys)
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(16);
}

function parseColor(hex: string): [number, number, number, number] {
  if (!hex || hex === 'transparent') return [0, 0, 0, 0];
  if (hex.startsWith('#')) {
    const h = hex.slice(1);
    if (h.length === 3) {
      const r = parseInt(h[0] + h[0], 16);
      const g = parseInt(h[1] + h[1], 16);
      const b = parseInt(h[2] + h[2], 16);
      return [r, g, b, 255];
    }
    if (h.length === 6) {
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      return [r, g, b, 255];
    }
  }
  return [0, 0, 0, 0];
}
