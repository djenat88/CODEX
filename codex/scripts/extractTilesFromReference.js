#!/usr/bin/env node
/**
 * extractTilesFromReference.js
 * 
 * 포켓몬 레퍼런스 타일셋 PNG에서 16x16 타일의 실제 픽셀 데이터를 추출합니다.
 * 추출된 데이터는 tilePixelData.ts에서 사용할 수 있는 형식으로 출력됩니다.
 * 
 * ⚠️ 저작권 보호: 추출된 색상/패턴을 "영감"으로만 사용하며, 원본을 그대로 복사하지 않습니다.
 * 
 * Usage: node scripts/extractTilesFromReference.js
 * Output: src/data/extractedTiles.json
 */

const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const REF_DIR = path.join(__dirname, '..', 'reference_old', 'pokemon-graphics', 'Tilesets');
const OUTPUT_PATH = path.join(__dirname, '..', 'src', 'data', 'extractedTiles.json');

// 타일셋 파일 (우선순위 순)
const TILESET_FILES = [
  'Outside.png',
  'Outdoor.png',
  'Hoenn.png',
  'Emerald outside.png',
];

function loadPng(filePath) {
  return new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .pipe(new PNG())
      .on('parsed', function () {
        resolve(this);
      })
      .on('error', reject);
  });
}

function getPixel(png, x, y) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return { r: 0, g: 0, b: 0, a: 0 };
  const idx = (y * png.width + x) * 4;
  return {
    r: png.data[idx],
    g: png.data[idx + 1],
    b: png.data[idx + 2],
    a: png.data[idx + 3],
  };
}

function colorToHex(r, g, b) {
  return '#' + r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0');
}

/**
 * 16x16 타일 영역에서 픽셀 데이터 추출
 * 최대 7색 팔레트로 양자화
 */
function extractTile16(png, tileX, tileY) {
  const px = tileX * 16;
  const py = tileY * 16;
  
  // 모든 픽셀의 색상 수집
  const colorMap = new Map(); // hex -> count
  const pixelColors = [];
  
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const p = getPixel(png, px + x, py + y);
      if (p.a < 128) {
        pixelColors.push(null); // transparent
        continue;
      }
      const hex = colorToHex(p.r, p.g, p.b);
      pixelColors.push(hex);
      colorMap.set(hex, (colorMap.get(hex) || 0) + 1);
    }
  }
  
  // 빈도순으로 상위 7색 선택 (팔레트)
  const sorted = [...colorMap.entries()].sort((a, b) => b[1] - a[1]);
  const palette = sorted.slice(0, 7).map(([hex]) => hex);
  
  // 각 픽셀을 팔레트 인덱스로 변환
  let pixels = '';
  for (const color of pixelColors) {
    if (color === null) {
      pixels += '0'; // transparent
      continue;
    }
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const pr = parseInt(palette[i].slice(1, 3), 16);
      const pg = parseInt(palette[i].slice(3, 5), 16);
      const pb = parseInt(palette[i].slice(5, 7), 16);
      const cr = parseInt(color.slice(1, 3), 16);
      const cg = parseInt(color.slice(3, 5), 16);
      const cb = parseInt(color.slice(5, 7), 16);
      const dist = Math.abs(pr - cr) + Math.abs(pg - cg) + Math.abs(pb - cb);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    pixels += String(bestIdx + 1); // 1-indexed (0 = transparent)
  }
  
  return { pixels, palette };
}

/**
 * 타일이 "흥미로운" 타일인지 판단 (단색이 아닌지)
 */
function isInterestingTile(tileData) {
  const uniqueChars = new Set(tileData.pixels.split(''));
  // 투명만 있거나 1색만 있으면 흥미롭지 않음
  if (uniqueChars.size <= 2) return false;
  // 투명이 90% 이상이면 스킵
  const transparentCount = (tileData.pixels.match(/0/g) || []).length;
  if (transparentCount > 230) return false;
  return true;
}

/**
 * 타일의 주요 색상 카테고리 분석
 */
function analyzeTileCategory(palette) {
  if (palette.length === 0) return 'unknown';
  
  let greenCount = 0, brownCount = 0, grayCount = 0, blueCount = 0;
  
  for (const hex of palette) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    
    if (g > r && g > b && g - r > 20) greenCount++;
    if (r > 100 && g > 60 && b < 100 && r > b) brownCount++;
    if (Math.abs(r - g) < 30 && Math.abs(g - b) < 30) grayCount++;
    if (b > r && b > g && b - r > 30) blueCount++;
  }
  
  if (greenCount >= 2) return 'vegetation'; // 나무, 덤불, 잔디
  if (grayCount >= 2) return 'stone'; // 바위, 돌
  if (brownCount >= 2) return 'earth'; // 흙, 나무줄기
  if (blueCount >= 2) return 'water';
  return 'other';
}

/**
 * 타일의 실루엣 분석 (높이/너비 비율, 투명 패턴)
 */
function analyzeSilhouette(pixels) {
  // 각 행에서 비투명 픽셀의 범위 계산
  let minRow = 16, maxRow = 0;
  let minCol = 16, maxCol = 0;
  let topHalfFill = 0, bottomHalfFill = 0;
  
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const ch = pixels[y * 16 + x];
      if (ch !== '0') {
        if (y < minRow) minRow = y;
        if (y > maxRow) maxRow = y;
        if (x < minCol) minCol = x;
        if (x > maxCol) maxCol = x;
        if (y < 8) topHalfFill++;
        else bottomHalfFill++;
      }
    }
  }
  
  const height = maxRow - minRow + 1;
  const width = maxCol - minCol + 1;
  const hasStalk = bottomHalfFill < topHalfFill * 0.5; // 아래쪽이 위쪽보다 훨씬 적으면 줄기 형태
  
  return { height, width, hasStalk, topHalfFill, bottomHalfFill };
}

async function main() {
  console.log('🔍 포켓몬 레퍼런스 타일셋에서 16x16 타일 추출 중...\n');
  
  const allTiles = [];
  
  for (const fileName of TILESET_FILES) {
    const fullPath = path.join(REF_DIR, fileName);
    if (!fs.existsSync(fullPath)) {
      console.log(`  ⚠ 파일 없음: ${fileName}`);
      continue;
    }
    
    let png;
    try {
      png = await loadPng(fullPath);
    } catch (e) {
      console.log(`  ⚠ 파싱 실패: ${fileName} - ${e.message}`);
      continue;
    }
    
    const tilesW = Math.floor(png.width / 16);
    const tilesH = Math.floor(png.height / 16);
    console.log(`  📄 ${fileName}: ${png.width}x${png.height}px = ${tilesW}x${tilesH} 타일`);
    
    let interesting = 0;
    for (let ty = 0; ty < tilesH; ty++) {
      for (let tx = 0; tx < tilesW; tx++) {
        const tile = extractTile16(png, tx, ty);
        if (!isInterestingTile(tile)) continue;
        
        const category = analyzeTileCategory(tile.palette);
        const silhouette = analyzeSilhouette(tile.pixels);
        
        allTiles.push({
          source: fileName,
          tileX: tx,
          tileY: ty,
          category,
          silhouette,
          pixels: tile.pixels,
          palette: tile.palette,
        });
        interesting++;
      }
    }
    console.log(`    → ${interesting}개 흥미로운 타일 발견`);
  }
  
  // 카테고리별 분류
  const byCategory = {};
  for (const t of allTiles) {
    if (!byCategory[t.category]) byCategory[t.category] = [];
    byCategory[t.category].push(t);
  }
  
  console.log('\n📊 카테고리별 타일 수:');
  for (const [cat, tiles] of Object.entries(byCategory)) {
    console.log(`  ${cat}: ${tiles.length}개`);
  }
  
  // 각 카테고리에서 대표 타일 선택
  const bestTiles = {};
  
  // vegetation 카테고리에서 나무 찾기 (줄기가 있는 것)
  if (byCategory.vegetation) {
    const trees = byCategory.vegetation.filter(t => t.silhouette.hasStalk && t.silhouette.height >= 12);
    const bushes = byCategory.vegetation.filter(t => !t.silhouette.hasStalk && t.silhouette.height <= 10);
    const tallVeg = byCategory.vegetation.filter(t => !t.silhouette.hasStalk && t.silhouette.height >= 10);
    
    bestTiles.tree = trees.slice(0, 5);
    bestTiles.bush = bushes.slice(0, 5);
    bestTiles.tallVegetation = tallVeg.slice(0, 5);
    
    console.log(`\n🌳 나무 후보: ${trees.length}개`);
    console.log(`🌿 덤불 후보: ${bushes.length}개`);
  }
  
  // stone 카테고리에서 바위 찾기
  if (byCategory.stone) {
    bestTiles.rock = byCategory.stone.slice(0, 5);
    console.log(`🪨 바위 후보: ${byCategory.stone.length}개`);
  }
  
  // earth 카테고리
  if (byCategory.earth) {
    bestTiles.earth = byCategory.earth.slice(0, 5);
  }
  
  // 결과 저장
  const output = {
    _comment: '포켓몬 레퍼런스에서 추출한 타일 데이터 (영감용, 원본 복사 금지)',
    _extractedAt: new Date().toISOString(),
    _totalTiles: allTiles.length,
    bestTiles,
    // 각 카테고리의 첫 3개만 상세 출력
    samples: {},
  };
  
  for (const [cat, tiles] of Object.entries(byCategory)) {
    output.samples[cat] = tiles.slice(0, 3).map(t => ({
      source: t.source,
      pos: `${t.tileX},${t.tileY}`,
      palette: t.palette,
      pixels: t.pixels,
      silhouette: t.silhouette,
    }));
  }
  
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf-8');
  console.log(`\n✅ 추출 완료: ${OUTPUT_PATH}`);
  console.log(`   총 ${allTiles.length}개 타일 분석`);
  
  // 콘솔에 나무/바위 대표 타일의 팔레트 출력
  console.log('\n=== 나무 대표 팔레트 ===');
  (bestTiles.tree || []).slice(0, 3).forEach((t, i) => {
    console.log(`  나무${i + 1} (${t.source} @${t.tileX},${t.tileY}): ${t.palette.join(', ')}`);
  });
  
  console.log('\n=== 바위 대표 팔레트 ===');
  (bestTiles.rock || []).slice(0, 3).forEach((t, i) => {
    console.log(`  바위${i + 1} (${t.source} @${t.tileX},${t.tileY}): ${t.palette.join(', ')}`);
  });
  
  console.log('\n=== 덤불 대표 팔레트 ===');
  (bestTiles.bush || []).slice(0, 3).forEach((t, i) => {
    console.log(`  덤불${i + 1} (${t.source} @${t.tileX},${t.tileY}): ${t.palette.join(', ')}`);
  });
}

main().catch(console.error);
