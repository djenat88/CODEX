import { Platform } from 'react-native';
import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';
import { addTileToLibrary, shouldReuseTile } from '../../storage/tileLibraryStorage';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

/**
 * 포켓몬 스타일 레퍼런스 팔레트
 * 실제 포켓몬 타일셋 PNG에서 추출한 색상 + 수동 보정 팔레트를 결합합니다.
 * ⚠️ 저작권 보호: 이 색상들은 "영감(inspiration)"으로만 사용하며,
 *    원본 타일 이미지를 그대로 복사하지 않습니다.
 */
const POKEMON_PALETTE_GUIDE = {
  // 레퍼런스 PNG에서 추출한 실제 색상 (reference_old/pokemon-graphics)
  grass: { light: '#A8D8A0', mid: '#78A860', dark: '#70C8A0', darker: '#609838' },
  dirt: { light: '#C0B048', dark: '#A08828', mid: '#A89048', sandy: '#989060' },
  tree: { canopy1: '#78A860', canopy2: '#A8D8A0', canopy3: '#88D8B8', trunk: '#886050' },
  water: { light: '#80D0F0', mid: '#4890D8', dark: '#4878D8', deep: '#3060B0' },
  building: { wall: '#D8E0E0', wallDark: '#A8B8C8', roof: '#C09060', roofBlue: '#4078B8' },
  stone: { light: '#888890', mid: '#787880', dark: '#606078', darker: '#505068' },
  fence: '#C09060',
  flower: { pink: '#A87060', yellow: '#D8C868', accent: '#E8E088' },
  rock: '#908888',
  // 추가 레퍼런스 색상 (추출된 상위 빈도)
  accent: { warm: '#D0C080', gold: '#D0C068', cream: '#D8E0E0' },
};

/**
 * 타일 종류별 AI에게 제공할 팔레트 힌트 문자열 생성
 */
function getPaletteHintForType(tileType: string): string {
  const g = POKEMON_PALETTE_GUIDE;
  const base = `Grass base: ${g.grass.light} (light yellow-green)`;

  switch (tileType.toLowerCase()) {
    case 'tree':
      return `${base}
Tree canopy: ${g.tree.canopy1}, ${g.tree.canopy2}, ${g.tree.canopy3} (yellow-green tones)
Tree trunk: ${g.tree.trunk} (warm brown)
Use rounded canopy shape, 2-3 canopy shades + trunk color.`;
    case 'rock':
    case 'boulder':
      return `${base}
Rock: ${g.rock}, ${g.stone.mid}, ${g.stone.light} (warm gray tones)
Use rounded rock shape with highlight on top-left.`;
    case 'flower':
      return `${base}
Flower pink: ${g.flower.pink}, Flower yellow: ${g.flower.yellow}
Grass: ${g.grass.light}, ${g.grass.mid}
Scatter small flower dots on grass base.`;
    case 'bush':
    case 'shrub':
      return `${base}
Bush: ${g.grass.dark}, ${g.grass.darker}, ${g.grass.mid}
Use a rounded bush blob, darker than grass.`;
    case 'water':
    case 'pond':
    case 'lake':
      return `Water: ${g.water.light}, ${g.water.mid}, ${g.water.dark}
Use gentle wave pattern with lighter center.`;
    case 'building':
    case 'house':
    case 'shop':
      return `Wall: ${g.building.wall}, ${g.building.wallDark}
Roof: ${g.building.roof} (warm yellow-orange)
Window: ${g.building.roofBlue} (light blue)
Use simple rectangular building with triangular roof.`;
    case 'fence':
      return `${base}
Fence: ${g.fence} (warm orange-brown)
Horizontal rails with vertical posts.`;
    case 'dirt':
    case 'path':
      return `${base}
Dirt: ${g.dirt.light}, ${g.dirt.mid}, ${g.dirt.dark}, ${g.dirt.sandy} (warm earth tones)
Blend dirt path into grass edges.`;
    default:
      return `${base}
General palette: wall=${g.building.wall}, accent=${g.building.roof}, detail=${g.water.mid}
Keep colors warm and pastel, matching Pokemon GBA style.`;
  }
}

/**
 * AI가 포켓몬 스타일의 16x16 픽셀 아트 타일을 생성합니다.
 * 먼저 라이브러리에서 재사용 가능한 타일을 확인하고,
 * 없으면 AI API를 호출하여 새로 생성한 뒤 라이브러리에 저장합니다.
 * 
 * @param tileType - 타일 종류 (예: "tree", "rock", "flower", "building")
 * @param style - 스타일 설명 (예: "pokemon style", "bright colors")
 * @returns 16x16 픽셀 데이터 문자열 (256자)
 */
export async function generateTilePixelArt(params: {
  tileType: string;
  style?: string;
  theme?: string;
  forceNew?: boolean; // true면 라이브러리 무시하고 항상 새로 생성
}): Promise<{ pixels: string; palette: string[]; fromLibrary?: boolean } | null> {
  const { tileType, style = 'pokemon style', theme = 'forest', forceNew = false } = params;

  // 1단계: 라이브러리에서 재사용 가능한 타일 확인
  if (!forceNew) {
    try {
      const { shouldReuse, savedTile } = await shouldReuseTile(tileType, theme);
      if (shouldReuse && savedTile) {
        console.log(`[TileGen] 라이브러리에서 재사용: ${tileType} (${savedTile.id})`);
        return {
          pixels: savedTile.pixels,
          palette: savedTile.palette,
          fromLibrary: true,
        };
      }
    } catch (e) {
      console.warn('[TileGen] 라이브러리 조회 실패, AI 생성으로 진행:', e);
    }
  }

  // 2단계: AI API로 새로 생성
  // 타일 종류별 추천 팔레트 가이드
  const paletteHint = getPaletteHintForType(tileType);

  const prompt = `Generate a 16x16 pixel art tile for a "${tileType}" in Pokemon GBA FireRed/LeafGreen style.
Theme: ${theme}

IMPORTANT COLOR REFERENCE (use these exact colors or very similar ones):
${paletteHint}

Rules:
- Return ONLY a JSON object: {"pixels":"...", "palette":["#hex1","#hex2","#hex3","#hex4"]}
- "pixels" = 256-char string (16x16), digits 0-4. 0=transparent, 1-4=palette index.
- Use the reference colors above to keep a unified pastel look across all tiles.
- Shapes should be simple, rounded, and cute like Pokemon GBA overworld tiles.
- Grass base should always use #A8D870 or similar light yellow-green.
- All tiles in the same map must feel visually cohesive.`;

  try {
    const url =
      Platform.OS === 'web'
        ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
        : 'https://api.openai.com/v1/chat/completions';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (Platform.OS !== 'web') headers.Authorization = `Bearer ${OPENAI_API_KEY}`;

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are a pixel art generator specializing in Pokemon GBA-style tiles. Return only valid JSON.',
          },
          { role: 'user', content: prompt },
        ],
        max_tokens: 500,
        temperature: 0.8, // 약간 높여서 다양성 증가
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      console.error('Tile generation failed:', response.status);
      return null;
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;

    const result = JSON.parse(content);
    if (!result.pixels || !result.palette) return null;

    // 픽셀 데이터 검증
    if (result.pixels.length !== 256) {
      console.error('Invalid pixel data length:', result.pixels.length);
      return null;
    }

    // 3단계: 생성된 타일을 라이브러리에 저장
    try {
      await addTileToLibrary({
        type: tileType,
        theme: theme,
        pixels: result.pixels,
        palette: result.palette,
        createdBy: 'anonymous', // TODO: 유저 ID 연동
      });
      console.log(`[TileGen] AI 생성 후 라이브러리에 저장: ${tileType} (${theme})`);
    } catch (e) {
      console.warn('[TileGen] 라이브러리 저장 실패:', e);
    }

    return {
      pixels: result.pixels,
      palette: result.palette,
      fromLibrary: false,
    };
  } catch (error) {
    console.error('Tile generation error:', error);
    return null;
  }
}

/**
 * 맵 테마에 맞는 타일 세트를 자동 생성합니다.
 * 라이브러리에 저장된 타일을 우선 사용하고, 없는 것만 AI로 생성합니다.
 */
export async function generateTileSet(theme: string): Promise<Map<string, { pixels: string; palette: string[] }>> {
  const tileTypes = ['tree', 'rock', 'flower', 'bush', 'grass'];
  const tileSet = new Map<string, { pixels: string; palette: string[] }>();

  // 병렬로 생성 (라이브러리 확인 + 필요시 AI 생성)
  const promises = tileTypes.map(async (type) => {
    const result = await generateTilePixelArt({ tileType: type, theme });
    if (result) {
      tileSet.set(type, { pixels: result.pixels, palette: result.palette });
    }
  });

  await Promise.all(promises);
  
  const fromLib = [...tileSet.entries()].filter(([_, v]) => (v as any).fromLibrary).length;
  console.log(`[TileGen] 타일셋 생성 완료: ${tileSet.size}개 (라이브러리: ${fromLib}, AI: ${tileSet.size - fromLib})`);
  
  return tileSet;
}
