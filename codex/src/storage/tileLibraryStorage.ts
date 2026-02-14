/**
 * AI가 생성한 타일을 저장하고 재사용하는 라이브러리 시스템
 * 
 * - 유저가 AI로 생성한 타일은 로컬에 저장됨
 * - 다른 유저가 맵을 만들 때 저장된 타일을 재사용 가능
 * - 같은 종류(예: "나무")라도 여러 변형이 저장되어 다양성 유지
 * - AI API 호출을 줄여 비용 절감
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const TILE_LIBRARY_KEY = '@codex_tile_library';
const MAX_REUSE_RATIO = 0.6; // 재사용 비율 (60%까지만 기존 타일 사용, 40%는 새로 생성)

export type SavedTile = {
  id: string;
  type: string; // "tree", "rock", "flower", "bush", "building" 등
  theme: string; // "forest", "city", "desert" 등
  pixels: string; // 256자 (16x16)
  palette: string[]; // 최대 7개 색상
  createdBy: string; // 유저 ID (익명이면 "anonymous")
  createdAt: number; // timestamp
  usageCount: number; // 사용 횟수
  rating: number; // 0-5 (기본 3)
};

export type TileLibrary = {
  tiles: SavedTile[];
  version: number;
};

const DEFAULT_LIBRARY: TileLibrary = {
  tiles: [],
  version: 1,
};

/**
 * 타일 라이브러리 로드
 */
export async function loadTileLibrary(): Promise<TileLibrary> {
  try {
    const raw = await AsyncStorage.getItem(TILE_LIBRARY_KEY);
    if (!raw) return DEFAULT_LIBRARY;
    const parsed = JSON.parse(raw) as TileLibrary;
    return parsed;
  } catch {
    return DEFAULT_LIBRARY;
  }
}

/**
 * 타일 라이브러리 저장
 */
export async function saveTileLibrary(library: TileLibrary): Promise<void> {
  try {
    await AsyncStorage.setItem(TILE_LIBRARY_KEY, JSON.stringify(library));
  } catch (e) {
    console.error('Failed to save tile library:', e);
  }
}

/**
 * AI가 생성한 타일을 라이브러리에 추가
 */
export async function addTileToLibrary(tile: Omit<SavedTile, 'id' | 'createdAt' | 'usageCount' | 'rating'>): Promise<SavedTile> {
  const library = await loadTileLibrary();
  
  const newTile: SavedTile = {
    ...tile,
    id: `tile_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    usageCount: 0,
    rating: 3,
  };

  // 타일은 삭제하지 않고 무한 축적 (유저가 명시적으로 초기화할 때만 삭제)
  library.tiles.push(newTile);
  await saveTileLibrary(library);
  return newTile;
}

/**
 * 특정 종류의 저장된 타일 중 랜덤으로 하나 선택
 * 다양성을 위해 확률적으로 선택 (최근 생성된 것 + 높은 평점 우선)
 */
export async function getRandomSavedTile(
  type: string,
  theme?: string,
): Promise<SavedTile | null> {
  const library = await loadTileLibrary();
  
  // 같은 종류의 타일 필터링
  let candidates = library.tiles.filter(t => t.type === type);
  
  // 테마가 지정되면 같은 테마 우선, 없으면 전체에서 선택
  if (theme) {
    const sameTheme = candidates.filter(t => t.theme === theme);
    if (sameTheme.length > 0) {
      // 70% 확률로 같은 테마에서, 30% 확률로 다른 테마에서 선택 (다양성)
      candidates = Math.random() < 0.7 ? sameTheme : candidates;
    }
  }

  if (candidates.length === 0) return null;

  // 가중치 기반 랜덤 선택 (평점 높고 최근 것 우선)
  const now = Date.now();
  const weights = candidates.map(t => {
    const ageDays = (now - t.createdAt) / (1000 * 60 * 60 * 24);
    const recencyBonus = Math.max(0.1, 1 - ageDays / 30); // 30일 이내면 보너스
    const ratingBonus = t.rating / 5;
    return recencyBonus * 0.3 + ratingBonus * 0.7;
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let random = Math.random() * totalWeight;
  
  for (let i = 0; i < candidates.length; i++) {
    random -= weights[i];
    if (random <= 0) {
      // 사용 횟수 증가
      const selected = candidates[i];
      selected.usageCount += 1;
      await saveTileLibrary(library);
      return selected;
    }
  }

  return candidates[candidates.length - 1];
}

/**
 * AI 맵 생성 시 타일을 가져오는 함수
 * 저장된 타일이 있으면 MAX_REUSE_RATIO 비율로 재사용, 나머지는 새로 생성
 * 
 * @returns { shouldReuse: boolean, savedTile: SavedTile | null }
 */
export async function shouldReuseTile(
  type: string,
  theme?: string,
): Promise<{ shouldReuse: boolean; savedTile: SavedTile | null }> {
  const library = await loadTileLibrary();
  const candidates = library.tiles.filter(t => t.type === type);
  
  if (candidates.length === 0) {
    return { shouldReuse: false, savedTile: null };
  }

  // MAX_REUSE_RATIO 확률로 재사용
  if (Math.random() < MAX_REUSE_RATIO) {
    const saved = await getRandomSavedTile(type, theme);
    return { shouldReuse: true, savedTile: saved };
  }

  return { shouldReuse: false, savedTile: null };
}

/**
 * 라이브러리 통계
 */
export async function getTileLibraryStats(): Promise<{
  totalTiles: number;
  typeBreakdown: Record<string, number>;
  themeBreakdown: Record<string, number>;
}> {
  const library = await loadTileLibrary();
  const typeBreakdown: Record<string, number> = {};
  const themeBreakdown: Record<string, number> = {};

  for (const tile of library.tiles) {
    typeBreakdown[tile.type] = (typeBreakdown[tile.type] ?? 0) + 1;
    themeBreakdown[tile.theme] = (themeBreakdown[tile.theme] ?? 0) + 1;
  }

  return {
    totalTiles: library.tiles.length,
    typeBreakdown,
    themeBreakdown,
  };
}

/**
 * 라이브러리 초기화
 */
export async function clearTileLibrary(): Promise<void> {
  await AsyncStorage.removeItem(TILE_LIBRARY_KEY);
}
