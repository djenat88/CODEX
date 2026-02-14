import type { NpcRole, SceneType, UgcMap, UgcScene, UgcNpc, ScenePortal, EncounterDialog } from '../../types/ugc';

const T = {
  FLOOR: 0,
  WALL: 1,
  WATER: 2,
  GRASS: 3,
  FLOWER: 4,
  BUSH: 5,
  ROCK: 6,
  TREE: 7,
  DOOR: 8,
  WINDOW: 9,
  ROOF: 10,
  FENCE: 11,
  HOUSE: 12,
  SHOP: 13,
  SCHOOL: 14,
  PARK: 15,
  DIRT: 93,
  STONE: 91,
} as const;

export type AutoMapTheme =
  | 'AIRPORT'
  | 'SCHOOL'
  | 'PARK'
  | 'SHOP'
  | 'CITY'
  | 'FOREST'
  | 'HOME'
  | 'DESERT'
  | 'OTHER';

function normalizeTheme(value: unknown): AutoMapTheme | null {
  if (typeof value !== 'string') return null;
  const upper = value.toUpperCase();
  const allowed: AutoMapTheme[] = ['AIRPORT', 'SCHOOL', 'PARK', 'SHOP', 'CITY', 'FOREST', 'HOME', 'DESERT', 'OTHER'];
  return allowed.includes(upper as AutoMapTheme) ? (upper as AutoMapTheme) : null;
}

export function inferAutoMapTheme(text: string): AutoMapTheme {
  const t = text.toLowerCase();
  if (/(desert|sand|oasis|dune|사막|모래|오아시스)/i.test(t)) return 'DESERT';
  if (/(airport|immigration|customs|gate|terminal|boarding|flight|passport|입국|출국|공항|심사)/i.test(t)) {
    return 'AIRPORT';
  }
  if (/(school|class|teacher|student|campus|시험|교실|학교)/i.test(t)) return 'SCHOOL';
  if (/(park|garden|picnic|playground|공원|산책)/i.test(t)) return 'PARK';
  if (/(shop|store|market|mall|counter|clerk|burger|cafe|상점|가게|카페|편의점)/i.test(t)) {
    return 'SHOP';
  }
  if (/(city|town|village|street|road|downtown|urban|neighborhood|빌딩|도시|거리|마을|시내|동네|번화가)/i.test(t)) return 'CITY';
  if (/(forest|woods|jungle|mountain|camp|숲|산|자연)/i.test(t)) return 'FOREST';
  if (/(home|house|apartment|room|집|방|아파트)/i.test(t)) return 'HOME';
  return 'OTHER';
}

function idx(x: number, y: number, width: number) {
  return y * width + x;
}

function fillTiles(width: number, height: number, tileId: number) {
  return Array.from({ length: width * height }, () => tileId);
}

function setBorder(tiles: number[], width: number, height: number, tileId: number) {
  for (let x = 0; x < width; x += 1) {
    tiles[idx(x, 0, width)] = tileId;
    tiles[idx(x, height - 1, width)] = tileId;
  }
  for (let y = 0; y < height; y += 1) {
    tiles[idx(0, y, width)] = tileId;
    tiles[idx(width - 1, y, width)] = tileId;
  }
}

function setRect(
  tiles: number[],
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  tileId: number
) {
  const x2 = Math.min(width - 1, x + w - 1);
  const y2 = Math.min(height - 1, y + h - 1);
  for (let yy = Math.max(0, y); yy <= y2; yy += 1) {
    for (let xx = Math.max(0, x); xx <= x2; xx += 1) {
      tiles[idx(xx, yy, width)] = tileId;
    }
  }
}

function scatter(
  tiles: number[],
  width: number,
  height: number,
  tileId: number,
  count: number,
  avoid: (x: number, y: number) => boolean
) {
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 20) {
    guard += 1;
    const x = 1 + Math.floor(Math.random() * (width - 2));
    const y = 1 + Math.floor(Math.random() * (height - 2));
    if (avoid(x, y)) continue;
    tiles[idx(x, y, width)] = tileId;
    placed += 1;
  }
}

function carvePath(tiles: number[], width: number, height: number, from: { x: number; y: number }, to: { x: number; y: number }) {
  let x = from.x;
  let y = from.y;
  while (x !== to.x || y !== to.y) {
    tiles[idx(x, y, width)] = T.FLOOR;
    if (x < to.x) x += 1;
    else if (x > to.x) x -= 1;
    else if (y < to.y) y += 1;
    else if (y > to.y) y -= 1;
  }
  tiles[idx(to.x, to.y, width)] = T.FLOOR;
}

function carvePathWithTile(
  tiles: number[],
  width: number,
  height: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  tileId: number
) {
  let x = from.x;
  let y = from.y;
  while (x !== to.x || y !== to.y) {
    tiles[idx(x, y, width)] = tileId;
    if (x < to.x) x += 1;
    else if (x > to.x) x -= 1;
    else if (y < to.y) y += 1;
    else if (y > to.y) y -= 1;
  }
  tiles[idx(to.x, to.y, width)] = tileId;
}

export function generateAutoMapTiles(params: {
  width: number;
  height: number;
  sceneType: SceneType;
  topicText: string;
  themeOverride?: AutoMapTheme | string;
  mapNotes?: {
    checkpoints?: Array<{ type: 'CHECKIN' | 'SECURITY' | 'GATE'; row: 'TOP' | 'MIDDLE' | 'BOTTOM'; count?: number }>;
    decor?: Array<{ type: 'TREE' | 'FLOWER' | 'ROCK' | 'FENCE'; count?: number }>;
  };
}): { tiles: number[]; theme: AutoMapTheme } {
  const { width, height, sceneType, topicText, themeOverride, mapNotes } = params;
  const normalizedOverride = normalizeTheme(themeOverride);
  const theme = normalizedOverride && normalizedOverride !== 'OTHER' ? normalizedOverride : inferAutoMapTheme(topicText);

  // ── rxdata 분석 결과 기반 ──
  // 야외: 경계=나무2줄벽(76%), 건물=4×4~6×5, 길=2~3타일폭
  // 실내: 20×15 중앙값, 벽+창문+문

  const isIndoor = sceneType === 'INDOOR';
  const baseTile = isIndoor ? T.FLOOR : theme === 'DESERT' ? T.DIRT : T.GRASS;
  const tiles = fillTiles(width, height, baseTile);

  const isGrass = (x: number, y: number) => tiles[idx(x, y, width)] === baseTile;

  if (isIndoor) {
    // ── 실내 맵 (기존 로직 유지 + 약간 개선) ──
    setBorder(tiles, width, height, T.WALL);
    const doorX = Math.floor(width / 2);
    tiles[idx(doorX, height - 1, width)] = T.DOOR;

    for (let x = 2; x < width - 2; x += 3) {
      tiles[idx(x, 0, width)] = T.WINDOW;
    }

    const counterY = Math.max(2, Math.floor(height / 2) - 1);
    for (let x = 2; x < width - 2; x += 2) {
      tiles[idx(x, counterY, width)] = T.SHOP;
    }

    if (theme === 'AIRPORT') {
      const islandY = Math.max(2, Math.floor(height / 2) - 3);
      for (let x = 2; x < width - 2; x += 3) {
        tiles[idx(x, islandY, width)] = T.SHOP;
        tiles[idx(x, islandY + 1, width)] = T.SHOP;
      }
      const queueY = Math.min(height - 3, counterY + 1);
      for (let x = 2; x < width - 2; x += 2) {
        tiles[idx(x, queueY, width)] = T.FENCE;
      }
      const securityY = Math.min(height - 4, counterY + 3);
      for (let x = 2; x < width - 2; x += 2) {
        tiles[idx(x, securityY, width)] = T.WALL;
      }
      tiles[idx(Math.floor(width / 2), securityY, width)] = T.DOOR;
      const gateY = Math.max(2, height - 5);
      for (let x = 2; x < width - 2; x += 3) {
        tiles[idx(x, gateY, width)] = T.FENCE;
      }
    }
  } else {
    // ══════════════════════════════════════════════════════
    // ── 야외 맵: 포켓몬 스타일 전면 개편 ──
    // 순서: ① 나무벽 경계 → ② 길 → ③ 건물 → ④ 여백 채우기
    // ══════════════════════════════════════════════════════

    const BORDER = 3; // 나무 벽 두께 (rxdata 분석: 경계 76%가 OBJECT=나무)
    const PATH_W = 3; // 길 폭 (2~3타일)
    const innerX0 = BORDER;
    const innerY0 = BORDER;
    const innerX1 = width - BORDER - 1;
    const innerY1 = height - BORDER - 1;
    const innerW = innerX1 - innerX0 + 1;
    const innerH = innerY1 - innerY0 + 1;

    // ── ① 나무 벽 경계 (2~3줄 두께) ──
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x < BORDER || x > width - BORDER - 1 || y < BORDER || y > height - BORDER - 1) {
          tiles[idx(x, y, width)] = T.TREE;
        }
      }
    }

    // ── ② 길 그리기 (메인 도로 + 갈림길) ──
    // 포켓몬 마을: 보통 T자 또는 십자 형태의 메인 도로
    // 도시/상점/공항/사막은 돌길, 나머지는 흙길
    const pathTile = (theme === 'DESERT' || theme === 'CITY' || theme === 'SHOP' || theme === 'AIRPORT') ? T.STONE : T.DIRT;
    const midX = Math.floor(width / 2);
    const midY = Math.floor(height / 2);

    // 메인 세로 도로 (남쪽 입구 → 중앙)
    const pathX0 = midX - Math.floor(PATH_W / 2);
    for (let y = innerY1; y >= innerY0; y--) {
      for (let dx = 0; dx < PATH_W; dx++) {
        const px = pathX0 + dx;
        if (px >= innerX0 && px <= innerX1) {
          tiles[idx(px, y, width)] = pathTile;
        }
      }
    }

    // 메인 가로 도로 (좌→우, 중앙 높이)
    const pathY0 = midY - Math.floor(PATH_W / 2);
    for (let x = innerX0; x <= innerX1; x++) {
      for (let dy = 0; dy < PATH_W; dy++) {
        const py = pathY0 + dy;
        if (py >= innerY0 && py <= innerY1) {
          tiles[idx(x, py, width)] = pathTile;
        }
      }
    }

    // 남쪽 입구 (나무벽에 구멍)
    for (let dy = 0; dy < BORDER; dy++) {
      for (let dx = 0; dx < PATH_W; dx++) {
        const px = pathX0 + dx;
        if (px >= 0 && px < width) {
          tiles[idx(px, height - 1 - dy, width)] = pathTile;
        }
      }
    }

    // 동쪽/서쪽 출구 (나무벽에 구멍)
    for (let dx = 0; dx < BORDER; dx++) {
      for (let dy = 0; dy < PATH_W; dy++) {
        const py = pathY0 + dy;
        if (py >= 0 && py < height) {
          tiles[idx(dx, py, width)] = pathTile; // 서쪽
          tiles[idx(width - 1 - dx, py, width)] = pathTile; // 동쪽
        }
      }
    }

    // ── ③ 건물 배치 (rxdata 분석: 4×4, 5×4, 5×5, 6×5가 가장 흔함) ──
    // 건물은 길 옆에 배치 (길에서 1~2타일 떨어진 곳)
    type BuildingDef = { w: number; h: number; tile: number };

    const getBuildingsForTheme = (): BuildingDef[] => {
      switch (theme) {
        case 'SHOP': return [
          { w: 5, h: 4, tile: T.SHOP },
          { w: 4, h: 4, tile: T.HOUSE },
          { w: 5, h: 4, tile: T.SHOP },
        ];
        case 'CITY': return [
          { w: 5, h: 5, tile: T.SHOP },
          { w: 6, h: 5, tile: T.SHOP },
          { w: 4, h: 4, tile: T.HOUSE },
          { w: 5, h: 4, tile: T.HOUSE },
        ];
        case 'SCHOOL': return [
          { w: 6, h: 5, tile: T.SCHOOL },
          { w: 4, h: 4, tile: T.HOUSE },
          { w: 5, h: 4, tile: T.SHOP },
        ];
        case 'PARK': return [
          { w: 4, h: 4, tile: T.PARK },
          { w: 4, h: 3, tile: T.HOUSE },
        ];
        case 'HOME': return [
          { w: 5, h: 4, tile: T.HOUSE },
          { w: 4, h: 4, tile: T.HOUSE },
          { w: 4, h: 3, tile: T.SHOP },
        ];
        case 'AIRPORT': return [
          { w: 6, h: 5, tile: T.SHOP },
          { w: 5, h: 4, tile: T.SHOP },
        ];
        case 'FOREST': return [
          { w: 4, h: 3, tile: T.HOUSE },
        ];
        case 'DESERT': return [
          { w: 4, h: 3, tile: T.HOUSE },
          { w: 4, h: 4, tile: T.SHOP },
        ];
        default: return [
          { w: 5, h: 4, tile: T.HOUSE },
          { w: 4, h: 4, tile: T.SHOP },
          { w: 4, h: 3, tile: T.HOUSE },
        ];
      }
    };

    const buildings = getBuildingsForTheme();

    // 건물 배치 영역: 길 기준 4사분면
    const zones = [
      // 좌상 (길 왼쪽, 길 위쪽)
      { x0: innerX0 + 1, y0: innerY0 + 1, x1: pathX0 - 2, y1: pathY0 - 2 },
      // 우상 (길 오른쪽, 길 위쪽)
      { x0: pathX0 + PATH_W + 1, y0: innerY0 + 1, x1: innerX1 - 1, y1: pathY0 - 2 },
      // 좌하 (길 왼쪽, 길 아래쪽)
      { x0: innerX0 + 1, y0: pathY0 + PATH_W + 1, x1: pathX0 - 2, y1: innerY1 - 1 },
      // 우하 (길 오른쪽, 길 아래쪽)
      { x0: pathX0 + PATH_W + 1, y0: pathY0 + PATH_W + 1, x1: innerX1 - 1, y1: innerY1 - 1 },
    ];

    for (let bi = 0; bi < buildings.length && bi < zones.length; bi++) {
      const b = buildings[bi];
      const z = zones[bi];
      const zw = z.x1 - z.x0 + 1;
      const zh = z.y1 - z.y0 + 1;
      if (zw < b.w + 1 || zh < b.h + 1) continue;

      // 건물을 존 중앙에 배치
      const bx = z.x0 + Math.floor((zw - b.w) / 2);
      const by = z.y0 + Math.floor((zh - b.h) / 2);

      // 지붕 (상단 2행)
      const roofRows = Math.min(2, b.h);
      for (let ry = 0; ry < roofRows; ry++) {
        for (let rx = 0; rx < b.w; rx++) {
          tiles[idx(bx + rx, by + ry, width)] = T.ROOF;
        }
      }
      // 벽 + 창문 (중간)
      for (let wy = roofRows; wy < b.h - 1; wy++) {
        for (let wx = 0; wx < b.w; wx++) {
          const isWindowPos = wx > 0 && wx < b.w - 1 && wx % 2 === 1;
          tiles[idx(bx + wx, by + wy, width)] = isWindowPos ? T.WINDOW : b.tile;
        }
      }
      // 하단 (문 포함)
      if (b.h > 2) {
        const doorRow = by + b.h - 1;
        for (let wx = 0; wx < b.w; wx++) {
          const isDoor = wx === Math.floor(b.w / 2);
          tiles[idx(bx + wx, doorRow, width)] = isDoor ? T.DOOR : b.tile;
        }
      }

      // 건물에서 길까지 연결 통로 (짧은 흙길)
      const buildingCenterX = bx + Math.floor(b.w / 2);
      const buildingBottomY = by + b.h;
      // 가장 가까운 길 타일까지 연결
      if (buildingBottomY <= pathY0) {
        for (let cy = buildingBottomY; cy <= pathY0; cy++) {
          tiles[idx(buildingCenterX, cy, width)] = pathTile;
        }
      } else if (by > pathY0 + PATH_W) {
        for (let cy = by - 1; cy >= pathY0 + PATH_W; cy--) {
          tiles[idx(buildingCenterX, cy, width)] = pathTile;
        }
      }
    }

    // ── ④ 여백 채우기 (테마별 차별화) ──
    // 길과 건물이 아닌 잔디 영역에만 배치

    if (theme === 'DESERT') {
      // 사막: 바위 + 오아시스
      scatter(tiles, width, height, T.ROCK, Math.floor(innerW * innerH / 25), (x, y) => !isGrass(x, y));
      const ox = Math.max(innerX0 + 2, Math.floor(width * 0.25));
      const oy = Math.max(innerY0 + 2, Math.floor(height * 0.35));
      setRect(tiles, width, height, ox, oy, 3, 2, T.WATER);
    } else if (theme === 'CITY' || theme === 'SHOP' || theme === 'AIRPORT') {
      // ── 도시/상점/공항: 나무 최소화, 가로수만 ──
      // 가로수: 길 양옆에만 규칙적으로 배치 (숲처럼 안 보이게)
      for (let y = innerY0; y <= innerY1; y += 4) {
        const leftTree = pathX0 - 1;
        const rightTree = pathX0 + PATH_W;
        if (leftTree >= innerX0 && isGrass(leftTree, y)) {
          tiles[idx(leftTree, y, width)] = T.TREE;
        }
        if (rightTree <= innerX1 && isGrass(rightTree, y)) {
          tiles[idx(rightTree, y, width)] = T.TREE;
        }
      }
      for (let x = innerX0; x <= innerX1; x += 4) {
        const topTree = pathY0 - 1;
        const bottomTree = pathY0 + PATH_W;
        if (topTree >= innerY0 && isGrass(x, topTree)) {
          tiles[idx(x, topTree, width)] = T.TREE;
        }
        if (bottomTree <= innerY1 && isGrass(x, bottomTree)) {
          tiles[idx(x, bottomTree, width)] = T.TREE;
        }
      }
      // 꽃밭 (약간만)
      const flowerCount = Math.floor(innerW * innerH / 80);
      scatter(tiles, width, height, T.FLOWER, flowerCount, (x, y) => !isGrass(x, y));
    } else {
      // ── 기타 테마 (FOREST, PARK, HOME, SCHOOL 등): 기존 로직 ──
      // 가로수: 길 양옆에 나무를 규칙적으로 배치
      for (let y = innerY0; y <= innerY1; y += 3) {
        const leftTree = pathX0 - 1;
        const rightTree = pathX0 + PATH_W;
        if (leftTree >= innerX0 && isGrass(leftTree, y)) {
          tiles[idx(leftTree, y, width)] = T.TREE;
        }
        if (rightTree <= innerX1 && isGrass(rightTree, y)) {
          tiles[idx(rightTree, y, width)] = T.TREE;
        }
      }
      for (let x = innerX0; x <= innerX1; x += 3) {
        const topTree = pathY0 - 1;
        const bottomTree = pathY0 + PATH_W;
        if (topTree >= innerY0 && isGrass(x, topTree)) {
          tiles[idx(x, topTree, width)] = T.TREE;
        }
        if (bottomTree <= innerY1 && isGrass(x, bottomTree)) {
          tiles[idx(x, bottomTree, width)] = T.TREE;
        }
      }

      // 빈 잔디 영역에 나무 군락
      const treeCount = Math.floor(innerW * innerH / (theme === 'FOREST' ? 15 : 35));
      scatter(tiles, width, height, T.TREE, treeCount, (x, y) => !isGrass(x, y));

      // 꽃밭
      const flowerCount = Math.floor(innerW * innerH / 50);
      scatter(tiles, width, height, T.FLOWER, flowerCount, (x, y) => !isGrass(x, y));

      // 바위
      const rockCount = Math.floor(innerW * innerH / 60);
      scatter(tiles, width, height, T.ROCK, rockCount, (x, y) => !isGrass(x, y));

      if (theme === 'FOREST') {
        const bushCount = Math.floor(innerW * innerH / 20);
        scatter(tiles, width, height, T.BUSH, bushCount, (x, y) => !isGrass(x, y));
      }
    }

    // 멀티타일 오브젝트 (2x2 큰 나무/바위)
    placeMultiTileObjects(tiles, width, height, baseTile);
  }

  // ── mapNotes 후처리 (기존 유지) ──
  if (mapNotes?.checkpoints?.length) {
    const rowToY = (row: 'TOP' | 'MIDDLE' | 'BOTTOM') => {
      if (row === 'TOP') return 2;
      if (row === 'MIDDLE') return Math.max(2, Math.floor(height / 2));
      return Math.max(2, height - 3);
    };

    for (const c of mapNotes.checkpoints) {
      const y = rowToY(c.row);
      const count = Math.max(1, c.count ?? 3);
      const step = Math.max(2, Math.floor((width - 4) / count));
      for (let i = 0; i < count; i += 1) {
        const x = 2 + i * step;
        if (x >= width - 2) continue;
        if (c.type === 'CHECKIN') tiles[idx(x, y, width)] = T.SHOP;
        if (c.type === 'SECURITY') tiles[idx(x, y, width)] = T.WALL;
        if (c.type === 'GATE') tiles[idx(x, y, width)] = T.FENCE;
      }
    }
  }

  if (mapNotes?.decor?.length) {
    for (const d of mapNotes.decor) {
      const count = Math.max(1, d.count ?? Math.floor((width * height) / 30));
      const tileId = d.type === 'TREE' ? T.TREE : d.type === 'FLOWER' ? T.FLOWER : d.type === 'ROCK' ? T.ROCK : T.FENCE;
      scatter(tiles, width, height, tileId, count, (x, y) => tiles[idx(x, y, width)] !== baseTile);
    }
  }

  return { tiles, theme };
}

// ── 멀티타일 오브젝트 배치 ──────────────────────────────
// 기존 1x1 나무/바위 중 일부를 2x2 큰 나무(100-103) / 큰 바위(110-113)로 교체
function placeMultiTileObjects(
  tiles: number[],
  width: number,
  height: number,
  baseTile: number,
) {
  const BIG_TREE = [100, 101, 102, 103]; // TL, TR, BL, BR
  const BIG_ROCK = [110, 111, 112, 113];

  // 2x2 영역이 모두 같은 tileId인 위치를 찾아 교체
  function tryPlace2x2(srcTile: number, parts: number[], maxCount: number) {
    let placed = 0;
    // 랜덤 순서로 탐색
    const coords: Array<[number, number]> = [];
    for (let y = 1; y < height - 2; y++) {
      for (let x = 1; x < width - 2; x++) {
        coords.push([x, y]);
      }
    }
    // Fisher-Yates shuffle
    for (let i = coords.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [coords[i], coords[j]] = [coords[j], coords[i]];
    }

    for (const [x, y] of coords) {
      if (placed >= maxCount) break;
      // 2x2 영역이 모두 srcTile인지 확인
      if (
        tiles[idx(x, y, width)] === srcTile &&
        tiles[idx(x + 1, y, width)] === srcTile &&
        tiles[idx(x, y + 1, width)] === srcTile &&
        tiles[idx(x + 1, y + 1, width)] === srcTile
      ) {
        tiles[idx(x, y, width)] = parts[0];
        tiles[idx(x + 1, y, width)] = parts[1];
        tiles[idx(x, y + 1, width)] = parts[2];
        tiles[idx(x + 1, y + 1, width)] = parts[3];
        placed++;
      }
    }
  }

  // 나무 중 일부를 큰 나무로 (최대 5개)
  const bigTreeMax = Math.max(1, Math.floor((width * height) / 400));
  tryPlace2x2(T.TREE, BIG_TREE, bigTreeMax);

  // 바위 중 일부를 큰 바위로 (최대 2개)
  const bigRockMax = Math.max(1, Math.floor((width * height) / 800));
  tryPlace2x2(T.ROCK, BIG_ROCK, bigRockMax);
}

// ══════════════════════════════════════════════════════════════
// ── 건물 실내 맵 + 포탈 + NPC 자동 생성 ──
// 야외 맵의 DOOR 타일을 스캔해서 각 건물마다 실내 씬을 만들어줌
// ══════════════════════════════════════════════════════════════

export type BuildingInfo = {
  /** 야외 맵에서 문 위치 */
  doorX: number;
  doorY: number;
  /** 건물 타일 타입 (SHOP, HOUSE, SCHOOL 등) */
  buildingTile: number;
  /** 건물 이름 */
  name: string;
};

/** 야외 맵 타일에서 건물 문 위치를 찾아 반환 */
export function findBuildingDoors(tiles: number[], width: number, height: number): BuildingInfo[] {
  const doors: BuildingInfo[] = [];
  let shopIdx = 1;
  let houseIdx = 1;
  let schoolIdx = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tiles[idx(x, y, width)] !== T.DOOR) continue;

      // 문 위의 타일로 건물 타입 판별
      let buildingTile: number = T.HOUSE;
      for (let dy = -1; dy >= -3; dy--) {
        const checkY = y + dy;
        if (checkY < 0) break;
        const t = tiles[idx(x, checkY, width)];
        if (t === T.SHOP || t === T.HOUSE || t === T.SCHOOL || t === T.PARK) {
          buildingTile = t;
          break;
        }
        // 옆 타일도 확인
        if (x > 0) {
          const tl = tiles[idx(x - 1, checkY, width)];
          if (tl === T.SHOP || tl === T.HOUSE || tl === T.SCHOOL || tl === T.PARK) {
            buildingTile = tl;
            break;
          }
        }
        if (x < width - 1) {
          const tr = tiles[idx(x + 1, checkY, width)];
          if (tr === T.SHOP || tr === T.HOUSE || tr === T.SCHOOL || tr === T.PARK) {
            buildingTile = tr;
            break;
          }
        }
      }

      let name: string;
      if (buildingTile === T.SHOP) { name = `Shop ${shopIdx++}`; }
      else if (buildingTile === T.SCHOOL) { name = `School ${schoolIdx++}`; }
      else { name = `House ${houseIdx++}`; }

      doors.push({ doorX: x, doorY: y, buildingTile, name });
    }
  }
  return doors;
}

/** 건물 타입에 맞는 실내 맵 타일 생성 */
function generateIndoorTiles(buildingTile: number, w: number, h: number): number[] {
  const tiles = fillTiles(w, h, T.FLOOR);
  setBorder(tiles, w, h, T.WALL);

  // 문 (하단 중앙)
  const doorX = Math.floor(w / 2);
  tiles[idx(doorX, h - 1, w)] = T.DOOR;

  // 창문 (상단 벽)
  for (let x = 2; x < w - 2; x += 2) {
    tiles[idx(x, 0, w)] = T.WINDOW;
  }

  if (buildingTile === T.SHOP) {
    // 상점: 카운터 (상단 근처)
    const counterY = 2;
    for (let x = 1; x < w - 1; x++) {
      tiles[idx(x, counterY, w)] = T.SHOP;
    }
    // 진열대 (양쪽 벽)
    for (let y = 3; y < h - 2; y += 2) {
      tiles[idx(1, y, w)] = T.FENCE;
      tiles[idx(w - 2, y, w)] = T.FENCE;
    }
  } else if (buildingTile === T.SCHOOL) {
    // 학교: 책상 줄
    for (let y = 2; y < h - 2; y += 2) {
      for (let x = 2; x < w - 2; x += 2) {
        tiles[idx(x, y, w)] = T.FENCE; // 책상
      }
    }
    // 칠판 (상단)
    for (let x = 2; x < w - 2; x++) {
      tiles[idx(x, 1, w)] = T.WALL;
    }
  } else {
    // 집: 테이블 + 의자
    const tableX = Math.floor(w / 2);
    const tableY = Math.floor(h / 2);
    tiles[idx(tableX, tableY, w)] = T.FENCE; // 테이블
    if (tableX > 1) tiles[idx(tableX - 1, tableY, w)] = T.FLOOR;
    if (tableX < w - 2) tiles[idx(tableX + 1, tableY, w)] = T.FLOOR;
    // 침대 (구석)
    tiles[idx(1, 1, w)] = T.HOUSE;
    tiles[idx(2, 1, w)] = T.HOUSE;
  }

  return tiles;
}

/** 건물 타입 → NPC 역할 */
function buildingToNpcRole(buildingTile: number): NpcRole {
  if (buildingTile === T.SHOP) return 'CLERK';
  if (buildingTile === T.SCHOOL) return 'TUTOR';
  return 'FRIEND';
}

/** 건물 타입 → NPC 이름 */
function buildingToNpcName(buildingTile: number, index: number): string {
  if (buildingTile === T.SHOP) return `Clerk ${index}`;
  if (buildingTile === T.SCHOOL) return `Teacher ${index}`;
  return `Resident ${index}`;
}

/** 건물 타입 → 인카운터 주제 */
function buildingToTopic(buildingTile: number): { topic: string; openingLine: string; persona: string } {
  if (buildingTile === T.SHOP) return {
    topic: 'Shopping / Ordering',
    openingLine: 'Welcome! What can I help you with today?',
    persona: 'You are a friendly shop clerk. Keep responses short and beginner-friendly. Ask one question at a time.',
  };
  if (buildingTile === T.SCHOOL) return {
    topic: 'Learning / Questions',
    openingLine: 'Hello! Ready to learn something new today?',
    persona: 'You are a patient and encouraging teacher. Explain things simply and ask follow-up questions to check understanding.',
  };
  return {
    topic: 'Casual conversation',
    openingLine: 'Hey! Nice to see you. How are you doing?',
    persona: 'You are a friendly neighbor. Have casual, everyday conversations. Keep it simple and natural.',
  };
}

export type GeneratedInteriors = {
  maps: UgcMap[];
  scenes: UgcScene[];
  npcs: UgcNpc[];
  portals: ScenePortal[];
  encounters: EncounterDialog[];
};

/**
 * 야외 맵의 건물 문을 스캔해서 각 건물마다:
 * - 실내 맵 (10×8)
 * - 실내 씬
 * - 양방향 포탈 (야외 문 ↔ 실내 문)
 * - NPC + 인카운터
 * 를 자동 생성
 */
export function generateBuildingInteriors(params: {
  overworldSceneId: string;
  tiles: number[];
  mapWidth: number;
  mapHeight: number;
  idPrefix?: string;
}): GeneratedInteriors {
  const { overworldSceneId, tiles, mapWidth, mapHeight, idPrefix = 'auto' } = params;
  const doors = findBuildingDoors(tiles, mapWidth, mapHeight);

  const result: GeneratedInteriors = {
    maps: [],
    scenes: [],
    npcs: [],
    portals: [],
    encounters: [],
  };

  doors.forEach((door, i) => {
    const suffix = `${idPrefix}_bldg_${i}`;
    const indoorW = 10;
    const indoorH = 8;
    const indoorDoorX = Math.floor(indoorW / 2);
    const indoorDoorY = indoorH - 1;

    // 실내 맵
    const indoorTiles = generateIndoorTiles(door.buildingTile, indoorW, indoorH);
    const indoorMap: UgcMap = {
      id: `map_${suffix}`,
      name: `${door.name} (Indoor)`,
      width: indoorW,
      height: indoorH,
      tiles: indoorTiles,
    };

    // 실내 씬
    const indoorScene: UgcScene = {
      id: `scene_${suffix}`,
      name: door.name,
      type: 'INDOOR',
      mapId: indoorMap.id,
    };

    // 포탈: 야외 → 실내 (DOOR 타일 자체에 배치)
    // 플레이어가 문 앞에서 위로 걸어가면 DOOR 타일에 도착 → Space로 진입
    const portalIn: ScenePortal = {
      id: `portal_in_${suffix}`,
      label: door.name,
      kind: door.buildingTile === T.SHOP ? 'SHOP_DOOR' : 'DOOR',
      fromSceneId: overworldSceneId,
      fromX: door.doorX,
      fromY: door.doorY,
      toSceneId: indoorScene.id,
      toX: indoorDoorX,
      toY: indoorDoorY - 1, // 실내 문 한 칸 위(안쪽)에 스폰
    };

    // 포탈: 실내 → 야외 (실내 문 위치에서 나가면 야외 문 바로 아래로)
    const exitY = Math.min(door.doorY + 1, mapHeight - 1);
    const portalOut: ScenePortal = {
      id: `portal_out_${suffix}`,
      label: door.name,
      kind: door.buildingTile === T.SHOP ? 'SHOP_DOOR' : 'DOOR',
      fromSceneId: indoorScene.id,
      fromX: indoorDoorX,
      fromY: indoorDoorY,
      toSceneId: overworldSceneId,
      toX: door.doorX,
      toY: exitY, // 야외 문 바로 아래(앞)에 스폰
    };

    // NPC
    const role = buildingToNpcRole(door.buildingTile);
    const npcName = buildingToNpcName(door.buildingTile, i + 1);
    const encounterId = `encounter_${suffix}`;

    const npc: UgcNpc = {
      id: `npc_${suffix}`,
      name: npcName,
      role,
      sceneId: indoorScene.id,
      x: Math.floor(indoorW / 2),
      y: 3, // 카운터/책상 근처
      encounterId,
    };

    // 인카운터
    const topicInfo = buildingToTopic(door.buildingTile);
    const encounter: EncounterDialog = {
      id: encounterId,
      title: `${door.name} - ${topicInfo.topic}`,
      language: 'en',
      topic: topicInfo.topic,
      openingLine: topicInfo.openingLine,
      npcName,
      npcPersona: topicInfo.persona,
    };

    result.maps.push(indoorMap);
    result.scenes.push(indoorScene);
    result.portals.push(portalIn, portalOut);
    result.npcs.push(npc);
    result.encounters.push(encounter);
  });

  return result;
}
