#!/usr/bin/env node
/**
 * 파싱된 맵 데이터에서 레이아웃 패턴을 분석합니다.
 * 
 * RPG Maker XP 타일 인덱스 규칙:
 * - 0~383: 오토타일 (48개 × 8세트, 각 세트가 하나의 오토타일)
 *   - 0~47: 오토타일 0 (보통 빈 타일)
 *   - 48~95: 오토타일 1
 *   - 96~143: 오토타일 2
 *   - ...
 *   - 336~383: 오토타일 7
 * - 384+: 일반 타일 (타일셋 이미지에서 왼→오, 위→아래 순서)
 *   - 384 = 타일셋 첫 번째 타일 (0,0)
 *   - 385 = (1,0), 386 = (2,0), ...
 *   - 타일셋이 8타일 폭이면: 384+y*8+x
 */

const fs = require('fs');
const path = require('path');

const mapsPath = path.resolve(__dirname, '../src/data/parsedMaps.json');
const maps = JSON.parse(fs.readFileSync(mapsPath, 'utf8'));

console.log(`총 ${maps.length}개 맵 로드됨\n`);

// ── 타일셋별 타일 카테고리 매핑 ──
// RPG Maker XP에서 오토타일 인덱스 → 카테고리
// 오토타일 0 (0~47): 보통 빈/투명
// 오토타일 1~7 (48~383): 지형 (잔디, 물, 길 등)
// 384+: 일반 타일 (건물, 나무, 바위 등)

function classifyTile(tileIdx) {
  if (tileIdx === 0) return 'EMPTY';
  if (tileIdx >= 1 && tileIdx <= 47) return 'AUTOTILE_0'; // 보통 빈 타일
  if (tileIdx >= 48 && tileIdx <= 95) return 'TERRAIN_1';  // 오토타일 1 (보통 물/풀)
  if (tileIdx >= 96 && tileIdx <= 143) return 'TERRAIN_2';
  if (tileIdx >= 144 && tileIdx <= 191) return 'TERRAIN_3';
  if (tileIdx >= 192 && tileIdx <= 239) return 'TERRAIN_4';
  if (tileIdx >= 240 && tileIdx <= 287) return 'TERRAIN_5';
  if (tileIdx >= 288 && tileIdx <= 335) return 'TERRAIN_6';
  if (tileIdx >= 336 && tileIdx <= 383) return 'TERRAIN_7';
  if (tileIdx >= 384) return 'OBJECT'; // 일반 타일 (건물, 나무, 소품 등)
  return 'UNKNOWN';
}

// ── 마을 맵 필터링 (tileset 21, 22가 야외 마을) ──
const outdoorTilesets = [21, 22]; // 야외 마을 타일셋
const indoorTilesets = [25, 3, 4, 5, 10]; // 실내 타일셋

const outdoorMaps = maps.filter(m => outdoorTilesets.includes(m.tilesetId) && m.layers);
const indoorMaps = maps.filter(m => indoorTilesets.includes(m.tilesetId) && m.layers);

console.log(`야외 맵: ${outdoorMaps.length}개`);
console.log(`실내 맵: ${indoorMaps.length}개\n`);

// ── 1. 맵 크기 분석 ──
function analyzeSizes(mapList, label) {
  const sizes = mapList.map(m => ({ w: m.width, h: m.height, area: m.width * m.height, name: m.name }));
  sizes.sort((a, b) => a.area - b.area);
  
  console.log(`=== ${label} 크기 분석 ===`);
  console.log(`개수: ${sizes.length}`);
  
  if (sizes.length === 0) return;
  
  const avgW = (sizes.reduce((s, m) => s + m.w, 0) / sizes.length).toFixed(1);
  const avgH = (sizes.reduce((s, m) => s + m.h, 0) / sizes.length).toFixed(1);
  const medianIdx = Math.floor(sizes.length / 2);
  
  console.log(`평균: ${avgW} × ${avgH}`);
  console.log(`중앙값: ${sizes[medianIdx].w} × ${sizes[medianIdx].h}`);
  console.log(`최소: ${sizes[0].w} × ${sizes[0].h} (${sizes[0].name})`);
  console.log(`최대: ${sizes[sizes.length-1].w} × ${sizes[sizes.length-1].h} (${sizes[sizes.length-1].name})`);
  
  // 크기 구간별 분포
  const buckets = {};
  for (const s of sizes) {
    const bucket = `${Math.ceil(s.w/10)*10}×${Math.ceil(s.h/10)*10}`;
    buckets[bucket] = (buckets[bucket] || 0) + 1;
  }
  console.log(`크기 분포:`, JSON.stringify(buckets));
  console.log();
}

analyzeSizes(outdoorMaps, '야외 맵');
analyzeSizes(indoorMaps, '실내 맵');

// ── 2. 타일 분포 분석 (레이어별) ──
function analyzeTileDistribution(mapList, label) {
  console.log(`=== ${label} 타일 분포 ===`);
  
  const layerStats = [{}, {}, {}]; // 3 레이어
  let totalTiles = [0, 0, 0];
  
  for (const map of mapList) {
    if (!map.layers) continue;
    for (let z = 0; z < Math.min(3, map.layers.length); z++) {
      for (const row of map.layers[z]) {
        for (const tile of row) {
          const cat = classifyTile(tile);
          layerStats[z][cat] = (layerStats[z][cat] || 0) + 1;
          totalTiles[z]++;
        }
      }
    }
  }
  
  for (let z = 0; z < 3; z++) {
    console.log(`\n레이어 ${z}:`);
    const sorted = Object.entries(layerStats[z]).sort((a, b) => b[1] - a[1]);
    for (const [cat, count] of sorted) {
      const pct = ((count / totalTiles[z]) * 100).toFixed(1);
      console.log(`  ${cat}: ${count} (${pct}%)`);
    }
  }
  console.log();
}

analyzeTileDistribution(outdoorMaps, '야외 맵');

// ── 3. 오브젝트 타일 클러스터 분석 (건물 크기 추정) ──
function analyzeObjectClusters(mapList) {
  console.log(`=== 오브젝트 클러스터 분석 (건물 크기 추정) ===\n`);
  
  const clusterSizes = []; // { w, h, area, mapName }
  
  for (const map of mapList) {
    if (!map.layers || map.layers.length < 2) continue;
    
    // 레이어 1 (오브젝트 레이어)에서 연결된 OBJECT 타일 클러스터 찾기
    const layer = map.layers[1]; // 보통 레이어 1이 오브젝트
    const h = layer.length;
    const w = layer[0].length;
    const visited = Array.from({ length: h }, () => Array(w).fill(false));
    
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (visited[y][x]) continue;
        const tile = layer[y][x];
        if (classifyTile(tile) !== 'OBJECT') continue;
        
        // BFS로 연결된 OBJECT 타일 찾기
        const queue = [[x, y]];
        visited[y][x] = true;
        let minX = x, maxX = x, minY = y, maxY = y;
        let count = 0;
        
        while (queue.length > 0) {
          const [cx, cy] = queue.shift();
          count++;
          minX = Math.min(minX, cx);
          maxX = Math.max(maxX, cx);
          minY = Math.min(minY, cy);
          maxY = Math.max(maxY, cy);
          
          for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            if (visited[ny][nx]) continue;
            if (classifyTile(layer[ny][nx]) !== 'OBJECT') continue;
            visited[ny][nx] = true;
            queue.push([nx, ny]);
          }
        }
        
        const cw = maxX - minX + 1;
        const ch = maxY - minY + 1;
        
        // 4타일 이상인 클러스터만 (작은 소품 제외)
        if (count >= 4) {
          clusterSizes.push({ w: cw, h: ch, area: count, mapName: map.name, mapId: map.id });
        }
      }
    }
  }
  
  // 클러스터 크기별 통계
  const sizeCount = {};
  for (const c of clusterSizes) {
    const key = `${c.w}×${c.h}`;
    sizeCount[key] = (sizeCount[key] || 0) + 1;
  }
  
  const sorted = Object.entries(sizeCount).sort((a, b) => b[1] - a[1]);
  console.log(`총 클러스터: ${clusterSizes.length}개`);
  console.log(`\n가장 흔한 오브젝트 크기 (상위 20):`);
  for (const [size, count] of sorted.slice(0, 20)) {
    console.log(`  ${size}: ${count}회`);
  }
  
  // 건물 크기 범위 (4x3 이상)
  const buildings = clusterSizes.filter(c => c.w >= 3 && c.h >= 3 && c.area >= 9);
  console.log(`\n건물급 클러스터 (3×3 이상): ${buildings.length}개`);
  const bSizeCount = {};
  for (const b of buildings) {
    const key = `${b.w}×${b.h}`;
    bSizeCount[key] = (bSizeCount[key] || 0) + 1;
  }
  const bSorted = Object.entries(bSizeCount).sort((a, b) => b[1] - a[1]);
  console.log(`건물 크기 분포 (상위 15):`);
  for (const [size, count] of bSorted.slice(0, 15)) {
    console.log(`  ${size}: ${count}회`);
  }
  
  console.log();
}

analyzeObjectClusters(outdoorMaps);

// ── 4. 길 패턴 분석 ──
function analyzePathPatterns(mapList) {
  console.log(`=== 길 패턴 분석 ===\n`);
  
  // 레이어 0에서 TERRAIN 타일의 분포를 분석
  // 길은 보통 특정 오토타일로 표현됨
  
  let pathTileCount = 0;
  let totalGroundTiles = 0;
  
  // 각 맵에서 "길"로 보이는 타일의 비율
  const pathRatios = [];
  
  for (const map of mapList) {
    if (!map.layers) continue;
    const layer0 = map.layers[0];
    let mapPathTiles = 0;
    let mapTotalTiles = 0;
    
    for (const row of layer0) {
      for (const tile of row) {
        mapTotalTiles++;
        totalGroundTiles++;
        const cat = classifyTile(tile);
        // TERRAIN_3, TERRAIN_4 등이 보통 길/흙 오토타일
        if (cat === 'TERRAIN_3' || cat === 'TERRAIN_4' || cat === 'TERRAIN_5') {
          mapPathTiles++;
          pathTileCount++;
        }
      }
    }
    
    if (mapTotalTiles > 0) {
      pathRatios.push({
        name: map.name,
        id: map.id,
        ratio: mapPathTiles / mapTotalTiles,
        pathTiles: mapPathTiles,
        total: mapTotalTiles,
      });
    }
  }
  
  pathRatios.sort((a, b) => b.ratio - a.ratio);
  
  console.log(`전체 길 타일 비율: ${((pathTileCount / totalGroundTiles) * 100).toFixed(1)}%`);
  console.log(`\n길 비율 높은 맵 (상위 10):`);
  for (const p of pathRatios.slice(0, 10)) {
    console.log(`  ${p.name} (Map${p.id}): ${(p.ratio * 100).toFixed(1)}% (${p.pathTiles}/${p.total})`);
  }
  
  console.log();
}

analyzePathPatterns(outdoorMaps);

// ── 5. 맵 경계 분석 ──
function analyzeBorders(mapList) {
  console.log(`=== 맵 경계 분석 ===\n`);
  
  const borderTypes = {};
  
  for (const map of mapList) {
    if (!map.layers) continue;
    
    // 레이어 0의 가장자리 타일 분석
    const layer0 = map.layers[0];
    const h = layer0.length;
    const w = layer0[0].length;
    
    // 상단 행
    const topTiles = layer0[0].map(t => classifyTile(t));
    // 좌측 열
    const leftTiles = layer0.map(row => classifyTile(row[0]));
    
    // 가장 흔한 경계 타일
    const allBorder = [...topTiles, ...leftTiles];
    const counts = {};
    for (const t of allBorder) {
      counts[t] = (counts[t] || 0) + 1;
    }
    
    const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (dominant) {
      borderTypes[dominant[0]] = (borderTypes[dominant[0]] || 0) + 1;
    }
  }
  
  console.log(`경계 타일 유형 분포:`);
  const sorted = Object.entries(borderTypes).sort((a, b) => b[1] - a[1]);
  for (const [type, count] of sorted) {
    console.log(`  ${type}: ${count}개 맵`);
  }
  console.log();
}

analyzeBorders(outdoorMaps);

// ── 6. 특정 마을 맵 상세 분석 (시각화) ──
function visualizeMap(map) {
  if (!map.layers) return;
  
  console.log(`=== ${map.name} (Map${map.id}) ${map.width}×${map.height} ===`);
  
  const layer0 = map.layers[0];
  const layer1 = map.layers.length > 1 ? map.layers[1] : null;
  
  // 간단한 ASCII 시각화 (축소)
  const scaleX = Math.max(1, Math.floor(map.width / 60));
  const scaleY = Math.max(1, Math.floor(map.height / 30));
  
  const charMap = {
    'EMPTY': ' ',
    'AUTOTILE_0': '.',
    'TERRAIN_1': '~', // 물
    'TERRAIN_2': ',', // 잔디 변형
    'TERRAIN_3': '#', // 길
    'TERRAIN_4': '=', // 길2
    'TERRAIN_5': '-',
    'TERRAIN_6': '+',
    'TERRAIN_7': '*',
    'OBJECT': '█',
    'UNKNOWN': '?',
  };
  
  let output = '';
  for (let y = 0; y < map.height; y += scaleY) {
    let line = '';
    for (let x = 0; x < map.width; x += scaleX) {
      const t0 = classifyTile(layer0[y][x]);
      const t1 = layer1 ? classifyTile(layer1[y][x]) : 'EMPTY';
      
      // 오브젝트가 있으면 오브젝트 표시, 아니면 지형
      const ch = t1 !== 'EMPTY' && t1 !== 'AUTOTILE_0' ? charMap[t1] || '?' : charMap[t0] || '?';
      line += ch;
    }
    output += line + '\n';
  }
  console.log(output);
}

// 마을 크기 맵 몇 개 시각화
const townMaps = outdoorMaps.filter(m => m.width >= 25 && m.width <= 60 && m.height >= 25 && m.height <= 60);
console.log(`마을 크기 맵 (25~60 × 25~60): ${townMaps.length}개\n`);

// 대표적인 마을 맵 3개 시각화
for (const map of townMaps.slice(0, 3)) {
  visualizeMap(map);
}

// ── 7. 결과 저장 ──
const patterns = {
  outdoorMapCount: outdoorMaps.length,
  indoorMapCount: indoorMaps.length,
  
  // 마을 맵 크기 통계
  townSizes: {
    avgWidth: Math.round(outdoorMaps.reduce((s, m) => s + m.width, 0) / outdoorMaps.length),
    avgHeight: Math.round(outdoorMaps.reduce((s, m) => s + m.height, 0) / outdoorMaps.length),
    medianWidth: outdoorMaps.map(m => m.width).sort((a, b) => a - b)[Math.floor(outdoorMaps.length / 2)],
    medianHeight: outdoorMaps.map(m => m.height).sort((a, b) => a - b)[Math.floor(outdoorMaps.length / 2)],
  },
  
  // 실내 맵 크기 통계
  indoorSizes: {
    avgWidth: indoorMaps.length > 0 ? Math.round(indoorMaps.reduce((s, m) => s + m.width, 0) / indoorMaps.length) : 0,
    avgHeight: indoorMaps.length > 0 ? Math.round(indoorMaps.reduce((s, m) => s + m.height, 0) / indoorMaps.length) : 0,
  },
  
  // 마을 맵 이름 목록 (참고용)
  townMapNames: townMaps.map(m => ({ id: m.id, name: m.name, w: m.width, h: m.height })),
};

const patternsPath = path.resolve(__dirname, '../src/data/mapPatterns.json');
fs.writeFileSync(patternsPath, JSON.stringify(patterns, null, 2));
console.log(`패턴 저장됨: ${patternsPath}`);
