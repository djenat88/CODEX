#!/usr/bin/env node
/**
 * extractReferencePalette.js
 * 
 * 포켓몬 레퍼런스 타일셋 PNG에서 주요 색상 팔레트를 추출합니다.
 * 추출된 팔레트는 AI 타일 생성 시 "영감(inspiration)"으로만 사용되며,
 * 원본 이미지를 그대로 복사하지 않습니다.
 * 
 * Usage: node scripts/extractReferencePalette.js
 * Output: src/data/referencePalette.json
 */

const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const REF_DIR = path.join(__dirname, '..', 'reference_old', 'pokemon-graphics');
const OUTPUT_PATH = path.join(__dirname, '..', 'src', 'data', 'referencePalette.json');

// 핵심 타일셋 파일들 (맵 타일에 가장 유용한 것들)
const TILESET_FILES = [
  'Tilesets/Outside.png',
  'Tilesets/Outdoor.png',
  'Tilesets/Hoenn.png',
  'Tilesets/Emerald outside.png',
  'Tilesets/Complete Johto Tileset.png',
  'Tilesets/JohtoCompactExterior.png',
  'Tilesets/Interior general.png',
  'Tilesets/Indoor.PNG',
];

const AUTOTILE_FILES = [
  'Autotiles/Grass-Autumn.png',
  'Autotiles/Light grass.png',
  'Autotiles/Dirt.png',
  'Autotiles/Sand.png',
  'Autotiles/Sea.png',
  'Autotiles/Lake.png',
  'Autotiles/Land.png',
  'Autotiles/Flowers1.png',
  'Autotiles/Flowers2.png',
  'Autotiles/Gravel.png',
  'Autotiles/Brick path.png',
  'Autotiles/White path.png',
];

/**
 * pngjs로 PNG 파일의 모든 픽셀을 디코딩하여 색상 빈도 추출
 */
function extractColorsFromPng(filePath) {
  return new Promise((resolve, reject) => {
    const colors = new Map();
    fs.createReadStream(filePath)
      .pipe(new PNG())
      .on('parsed', function () {
        const data = this.data; // RGBA buffer
        const totalPixels = this.width * this.height;
        // 큰 이미지는 샘플링
        const step = Math.max(1, Math.floor(totalPixels / 60000));
        
        for (let p = 0; p < totalPixels; p += step) {
          const i = p * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          
          if (a < 128) continue; // 투명 제외
          if (r + g + b < 30) continue; // 거의 검정 제외
          if (r > 250 && g > 250 && b > 250) continue; // 거의 흰색 제외
          
          // 8단계로 양자화하여 비슷한 색 그룹화
          const qr = Math.round(r / 8) * 8;
          const qg = Math.round(g / 8) * 8;
          const qb = Math.round(b / 8) * 8;
          const hex = '#' + qr.toString(16).padStart(2, '0') + qg.toString(16).padStart(2, '0') + qb.toString(16).padStart(2, '0');
          colors.set(hex.toUpperCase(), (colors.get(hex.toUpperCase()) || 0) + 1);
        }
        
        resolve(colors);
      })
      .on('error', reject);
  });
}

/**
 * 색상을 카테고리별로 분류
 */
function categorizeColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (r + g + b) / 3;
  
  if (lum < 60) return 'dark';
  if (lum > 220) return 'light';
  
  if (g > r && g > b && g - r > 30) return 'green';
  if (b > r && b > g && b - r > 30) return 'blue';
  if (r > g && r > b && r - g > 30) return 'red';
  if (r > 150 && g > 100 && b < 100) return 'brown';
  if (r > 180 && g > 180 && b < 120) return 'yellow';
  if (max - min < 30) return 'gray';
  
  return 'other';
}

async function main() {
  console.log('🎨 포켓몬 레퍼런스 타일셋에서 팔레트 추출 중...\n');
  
  const allColors = new Map();
  const categoryColors = {};
  let processedFiles = 0;
  
  const allFiles = [...TILESET_FILES, ...AUTOTILE_FILES];
  
  for (const relPath of allFiles) {
    const fullPath = path.join(REF_DIR, relPath);
    if (!fs.existsSync(fullPath)) {
      console.log(`  ⚠ 파일 없음: ${relPath}`);
      continue;
    }
    
    let colors;
    try {
      colors = await extractColorsFromPng(fullPath);
    } catch (e) {
      console.log(`  ⚠ 파싱 실패: ${relPath} - ${e.message}`);
      continue;
    }
    
    for (const [hex, count] of colors) {
      allColors.set(hex, (allColors.get(hex) || 0) + count);
    }
    
    processedFiles++;
    console.log(`  ✓ ${relPath} (${colors.size}색)`);
  }
  
  // 빈도순 정렬 후 상위 색상 추출
  const sorted = [...allColors.entries()].sort((a, b) => b[1] - a[1]);
  
  // 카테고리별 분류
  const categories = { green: [], blue: [], brown: [], red: [], yellow: [], gray: [], dark: [], light: [], other: [] };
  
  for (const [hex, count] of sorted) {
    const cat = categorizeColor(hex);
    if (categories[cat] && categories[cat].length < 8) {
      categories[cat].push(hex);
    }
  }
  
  // 맵 타일 생성에 유용한 팔레트 구성
  const palette = {
    _comment: '포켓몬 레퍼런스에서 추출한 색상 팔레트 (AI 타일 생성 영감용, 원본 복사 금지)',
    _source: 'reference_old/pokemon-graphics/Tilesets + Autotiles',
    _extractedAt: new Date().toISOString(),
    _totalFiles: processedFiles,
    _totalUniqueColors: allColors.size,
    
    // 타일 종류별 추천 팔레트
    grass: {
      description: '잔디/풀밭 계열',
      colors: categories.green.slice(0, 6),
    },
    water: {
      description: '물/바다/호수 계열',
      colors: categories.blue.slice(0, 6),
    },
    earth: {
      description: '흙/모래/길 계열',
      colors: categories.brown.slice(0, 6),
    },
    building: {
      description: '건물/지붕 계열',
      colors: [...categories.red.slice(0, 3), ...categories.yellow.slice(0, 3)],
    },
    stone: {
      description: '돌/바위/벽 계열',
      colors: categories.gray.slice(0, 6),
    },
    accent: {
      description: '꽃/장식 등 강조색',
      colors: [...categories.red.slice(0, 2), ...categories.yellow.slice(0, 2), ...categories.other.slice(0, 2)],
    },
    
    // 상위 30개 전체 색상 (빈도순)
    topColors: sorted.slice(0, 30).map(([hex]) => hex),
  };
  
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(palette, null, 2), 'utf-8');
  console.log(`\n✅ 팔레트 저장 완료: ${OUTPUT_PATH}`);
  console.log(`   총 ${processedFiles}개 파일에서 ${allColors.size}개 고유 색상 추출`);
  console.log(`   카테고리: green=${categories.green.length}, blue=${categories.blue.length}, brown=${categories.brown.length}, gray=${categories.gray.length}`);
}

main().catch(console.error);
