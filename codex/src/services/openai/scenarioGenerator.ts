import { Platform } from 'react-native';

import type { EncounterDialog, NpcRole, SceneType, VisualProp } from '../../types/ugc';
import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

export type ScenarioDraft = {
  title: string;
  topic: string;
  npcName: string;
  npcRole: NpcRole;
  npcPersona: string;
  openingLine: string;
  sceneName: string;
  sceneType: SceneType;
  mapName: string;
  mapWidth: number;
  mapHeight: number;
  mapTheme?: MapTheme;
  mapNotes?: MapNotes;
  visualProps?: VisualProp[];
  npcX?: number;
  npcY?: number;
};

export type MapTheme = 'AIRPORT' | 'SCHOOL' | 'PARK' | 'SHOP' | 'CITY' | 'FOREST' | 'HOME' | 'DESERT' | 'OTHER';

export type MapNotes = {
  checkpoints?: Array<{
    type: 'CHECKIN' | 'SECURITY' | 'GATE';
    row: 'TOP' | 'MIDDLE' | 'BOTTOM';
    count?: number;
  }>;
  decor?: Array<{
    type: 'TREE' | 'FLOWER' | 'ROCK' | 'FENCE';
    count?: number;
  }>;
};

type CheckpointNote = NonNullable<MapNotes['checkpoints']>[number];
type DecorNote = NonNullable<MapNotes['decor']>[number];

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

const ROLES: NpcRole[] = ['CLERK', 'SECURITY', 'FRIEND', 'TUTOR', 'OTHER'];
const SCENES: SceneType[] = ['OVERWORLD', 'INDOOR', 'ENCOUNTER'];
const MAP_THEMES: MapTheme[] = ['AIRPORT', 'SCHOOL', 'PARK', 'SHOP', 'CITY', 'FOREST', 'HOME', 'DESERT', 'OTHER'];

const MIN_MAP_SIZE = 6;
// 100x100 같은 요청을 지원하되, 너무 큰 값은 방어적으로 제한.
const MAX_MAP_SIZE = 120;

function safeString(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return fallback;
}

function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function extractRequestedMapSize(prompt: string): { w: number; h: number } | null {
  const t = (prompt || '').trim();
  if (!t) return null;

  // 100x100, 100×100, 100 by 100
  const m1 = t.match(/\b(\d{1,4})\s*(?:x|×|\*)\s*(\d{1,4})\b/i) ?? t.match(/\b(\d{1,4})\s*(?:by)\s*(\d{1,4})\b/i);
  if (m1) {
    const w = Number(m1[1]);
    const h = Number(m1[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { w, h };
  }

  // 가로 100 세로 100 (순서 바뀌어도)
  const m2 = t.match(/(?:가로|너비|폭)\s*(\d{1,4})\s*(?:타일|칸)?[\s,]*?(?:세로|높이)\s*(\d{1,4})/);
  if (m2) {
    const w = Number(m2[1]);
    const h = Number(m2[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { w, h };
  }
  const m3 = t.match(/(?:세로|높이)\s*(\d{1,4})\s*(?:타일|칸)?[\s,]*?(?:가로|너비|폭)\s*(\d{1,4})/);
  if (m3) {
    const h = Number(m3[1]);
    const w = Number(m3[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { w, h };
  }

  // 가로 세로 100 / 세로 가로 100 / 100타일씩 (가로/세로 맥락이 있을 때)
  const m4 = t.match(/(?:가로\s*세로|세로\s*가로)\s*(\d{1,4})/);
  if (m4) {
    const n = Number(m4[1]);
    if (Number.isFinite(n) && n > 0) return { w: n, h: n };
  }

  if (/(가로|너비|폭)/.test(t) && /(세로|높이)/.test(t)) {
    const m5 = t.match(/\b(\d{1,4})\b\s*(?:타일|칸)?\s*씩/);
    if (m5) {
      const n = Number(m5[1]);
      if (Number.isFinite(n) && n > 0) return { w: n, h: n };
    }
  }

  return null;
}

function normalizeRole(value: unknown): NpcRole {
  if (typeof value === 'string') {
    const upper = value.toUpperCase();
    if ((ROLES as string[]).includes(upper)) return upper as NpcRole;
  }
  return 'OTHER';
}

function normalizeScene(value: unknown): SceneType {
  if (typeof value === 'string') {
    const upper = value.toUpperCase();
    if ((SCENES as string[]).includes(upper)) return upper as SceneType;
  }
  // 기본값을 OVERWORLD로 → 건물 + 실내 맵이 자동 생성됨
  return 'OVERWORLD';
}

function normalizeMapTheme(value: unknown): MapTheme | undefined {
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw) return undefined;

  const upper = raw.toUpperCase();
  if ((MAP_THEMES as string[]).includes(upper)) return upper as MapTheme;

  // 흔한 동의어/자연어
  if (/(DESERT|SAND|OASIS|DUNE)/i.test(raw) || /(사막|모래|오아시스)/.test(raw)) return 'DESERT';
  return undefined;
}

function normalizeMapNotes(value: unknown): MapNotes | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as any;
  const out: MapNotes = {};

  if (Array.isArray(v.checkpoints)) {
    out.checkpoints = v.checkpoints
      .map((c: any) => {
        const type = typeof c?.type === 'string' ? c.type.toUpperCase() : '';
        const row = typeof c?.row === 'string' ? c.row.toUpperCase() : '';
        const count = Number.isFinite(Number(c?.count)) ? Math.max(1, Number(c.count)) : undefined;
        if (!['CHECKIN', 'SECURITY', 'GATE'].includes(type)) return null;
        if (!['TOP', 'MIDDLE', 'BOTTOM'].includes(row)) return null;
        return { type, row, count } as CheckpointNote;
      })
      .filter((entry: CheckpointNote | null): entry is CheckpointNote => entry != null);
  }

  if (Array.isArray(v.decor)) {
    out.decor = v.decor
      .map((d: any) => {
        const type = typeof d?.type === 'string' ? d.type.toUpperCase() : '';
        const count = Number.isFinite(Number(d?.count)) ? Math.max(1, Number(d.count)) : undefined;
        if (!['TREE', 'FLOWER', 'ROCK', 'FENCE'].includes(type)) return null;
        return { type, count } as DecorNote;
      })
      .filter((entry: DecorNote | null): entry is DecorNote => entry != null);
  }

  return out.checkpoints || out.decor ? out : undefined;
}

function tryParseJson(raw: string): any | null {
  try {
    return JSON.parse(raw);
  } catch {
    // Try to extract JSON block
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

export async function generateScenarioFromPrompt(prompt: string): Promise<ScenarioDraft> {
  if (!prompt.trim()) {
    throw new Error('상황 설명이 비어 있습니다.');
  }

  // Web: use proxy. Native: direct call.
  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    console.warn('OpenAI API key not found, using fallback scenario');
    return fallbackScenario(prompt);
  }

  const systemPrompt = `You are a game scenario generator for a language learning app.
Return ONLY valid JSON (no markdown) with these keys:
- title (string)
- topic (string)
- npcName (string)
- npcRole (one of: CLERK, SECURITY, FRIEND, TUTOR, OTHER)
- npcPersona (string, 1-2 sentences)
- openingLine (string, 1-2 sentences)
- sceneName (string)
- sceneType (one of: OVERWORLD, INDOOR, ENCOUNTER)
- mapName (string)
- mapWidth (number 6-120)
- mapHeight (number 6-120)
- mapTheme (one of: AIRPORT, SCHOOL, PARK, SHOP, CITY, FOREST, HOME, DESERT, OTHER)
- mapNotes (object, optional)
- mapNotes.checkpoints: array of { type: CHECKIN|SECURITY|GATE, row: TOP|MIDDLE|BOTTOM, count?: number }
- mapNotes.decor: array of { type: TREE|FLOWER|ROCK|FENCE, count?: number }
- npcX (number, optional)
- npcY (number, optional)
- visualProps (optional array of visual prop objects: MENU, DOCUMENT, IMAGE)

Constraints:
- Keep English learning friendly.
- Make openingLine proactive and character-specific (e.g., clerks offer help; locals greet; security asks for documents).
- Keep openingLine short (1-2 sentences).
- Default to OVERWORLD with a 30x24 map so buildings and interiors are auto-generated.
- Only use INDOOR if the user explicitly asks for a single indoor room (e.g. "just a room").
- Ensure JSON is parseable.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: prompt },
  ];

  const url =
    Platform.OS === 'web'
      ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
      : 'https://api.openai.com/v1/chat/completions';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (Platform.OS !== 'web') headers.Authorization = `Bearer ${OPENAI_API_KEY}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages,
        max_tokens: 350,
        temperature: 0.6,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.toLowerCase().includes('aborted')) {
      return fallbackScenario(prompt);
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Scenario API error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  const content = data?.choices?.[0]?.message?.content?.trim() || '';
  const parsed = tryParseJson(content);
  if (!parsed) {
    return fallbackScenario(prompt);
  }

  return normalizeScenario(parsed, prompt);
}

function normalizeScenario(parsed: any, prompt: string): ScenarioDraft {
  const title = safeString(parsed.title, 'Custom Scenario');
  const topic = safeString(parsed.topic, 'Everyday conversation');
  let npcRole = normalizeRole(parsed.npcRole);
  const roleHint = `${topic} ${prompt}`;
  if (/(direction|bathroom|toilet|restroom|street|city|ask for help)/i.test(roleHint) && npcRole === 'CLERK') {
    npcRole = 'OTHER';
  }
  if (/(화장실|길|길찾기|방향|위치|도와|도움)/i.test(roleHint) && npcRole === 'CLERK') {
    npcRole = 'OTHER';
  }
  let npcName = safeString(parsed.npcName, 'Alex');
  if (npcRole !== 'CLERK' && /clerk/i.test(npcName)) {
    npcName = 'Alex';
  }
  const npcPersona = safeString(parsed.npcPersona, 'A friendly local who wants to help.');
  const openingLineRaw = safeString(parsed.openingLine, '');
  const openingLine = openingLineRaw || makeOpeningLine({
    role: npcRole,
    topic,
  });
  const sceneName = safeString(parsed.sceneName, `${title} Scene`);
  const sceneType = normalizeScene(parsed.sceneType);
  const mapName = safeString(parsed.mapName, `${title} Map`);
  const requested = extractRequestedMapSize(prompt);
  const parsedW = Number(parsed.mapWidth ?? 12);
  const parsedH = Number(parsed.mapHeight ?? 10);
  const mapWidth = clamp(requested?.w ?? parsedW, MIN_MAP_SIZE, MAX_MAP_SIZE);
  const mapHeight = clamp(requested?.h ?? parsedH, MIN_MAP_SIZE, MAX_MAP_SIZE);
  const mapTheme = normalizeMapTheme(parsed.mapTheme);
  const mapNotes = normalizeMapNotes(parsed.mapNotes);
  const npcX = Number.isFinite(Number(parsed.npcX)) ? Number(parsed.npcX) : undefined;
  const npcY = Number.isFinite(Number(parsed.npcY)) ? Number(parsed.npcY) : undefined;

  const visualProps = Array.isArray(parsed.visualProps) ? (parsed.visualProps as VisualProp[]) : undefined;

  return {
    title,
    topic,
    npcName,
    npcRole,
    npcPersona,
    openingLine,
    sceneName,
    sceneType,
    mapName,
    mapWidth,
    mapHeight,
    mapTheme,
    mapNotes,
    visualProps,
    npcX,
    npcY,
  };
}

function fallbackScenario(prompt: string): ScenarioDraft {
  const requested = extractRequestedMapSize(prompt);
  // 폴백도 OVERWORLD + 30x24 → 건물/실내 자동 생성
  const mapWidth = clamp(requested?.w ?? 30, MIN_MAP_SIZE, MAX_MAP_SIZE);
  const mapHeight = clamp(requested?.h ?? 24, MIN_MAP_SIZE, MAX_MAP_SIZE);
  return {
    title: 'Custom Scenario',
    topic: prompt.slice(0, 80) || 'Everyday conversation',
    npcName: 'Alex',
    npcRole: 'OTHER',
    npcPersona: 'A friendly local who is open to help.',
    openingLine: makeOpeningLine({ role: 'OTHER', topic: prompt }),
    sceneName: 'Custom Scene',
    sceneType: 'OVERWORLD',
    mapName: 'Custom Map',
    mapWidth,
    mapHeight,
  };
}

function makeOpeningLine(params: { role: NpcRole; topic: string }): string {
  const topic = params.topic.toLowerCase();
  switch (params.role) {
    case 'CLERK':
      return topic.includes('order') || topic.includes('food')
        ? 'Hi! What can I get for you today?'
        : 'Hello! How can I help you?';
    case 'SECURITY':
      return 'Hello. May I see your passport or ticket, please?';
    case 'TUTOR':
      return 'Hi! Ready to practice English together?';
    case 'FRIEND':
      return 'Hey! Nice to see you. What’s up?';
    case 'OTHER':
    default:
      return topic.includes('direction') || topic.includes('bathroom') || topic.includes('toilet')
        ? 'Hi there! You look like you need help. What’s going on?'
        : 'Hello! How can I help you today?';
  }
}
