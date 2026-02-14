import { Platform } from 'react-native';

import type { EncounterDialog, NpcRole, SceneType } from '../../types/ugc';
import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

export type AiResult = {
  npcText: string;
  tutorFeedback?: string;
};

export type GeneratedNpcIdentity = {
  name: string;
  persona: string;
  openingLine: string;
};

export type EncounterLocationContext = {
  npcId?: string;
  npcName?: string;
  npcRole?: NpcRole;
  sceneId?: string;
  sceneName?: string;
  sceneType?: SceneType;
  mapId?: string;
  mapName?: string;
  position?: { x: number; y: number };
  playerPosition?: { x: number; y: number };
};

function formatLocationContext(ctx?: EncounterLocationContext): string {
  if (!ctx) return '';
  const parts: string[] = [];
  if (ctx.sceneName || ctx.sceneType) {
    parts.push(`Scene: ${ctx.sceneName ?? 'unknown'}${ctx.sceneType ? ` (${ctx.sceneType})` : ''}`);
  }
  if (ctx.mapName) parts.push(`Map: ${ctx.mapName}`);
  if (ctx.npcRole || ctx.npcName) {
    parts.push(`NPC: ${[ctx.npcRole, ctx.npcName].filter(Boolean).join(' - ')}`);
  }
  if (ctx.position) parts.push(`NPC position: (${ctx.position.x}, ${ctx.position.y})`);
  if (ctx.playerPosition) parts.push(`Player position: (${ctx.playerPosition.x}, ${ctx.playerPosition.y})`);
  return parts.join(' | ');
}

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export async function generateNpcIdentity(params: {
  role: string;
  sceneName?: string;
  mapName?: string;
  position?: { x: number; y: number };
  envNote?: string;
}): Promise<GeneratedNpcIdentity> {
  const { role, sceneName, mapName, position, envNote } = params;

  // Web: use proxy; Native: require API key
  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    throw new Error('OpenAI API key missing for NPC identity generation');
  }

  const locationLine = [sceneName, mapName].filter(Boolean).join(' / ');
  const posLine = position ? `Position: (${position.x}, ${position.y})` : '';
  const envLine = envNote ? `Env: ${envNote}` : '';

  const system = `Create a grounded NPC identity. Never assume airports unless location explicitly says airport.
Return concise JSON with keys: name, persona, openingLine.
Constraints: persona <= 180 chars, openingLine <= 120 chars, friendly and location-appropriate.`;

  const user = `Role: ${role}
Location: ${locationLine || 'Unknown'}
${posLine}
${envLine}
Rules: Match tone to the place. If it's a town/forest/building, act like a guard appropriate to that spot (gate guard, mall security, lobby guard, ranger, etc.). Avoid airport vibes unless clearly an airport.`;

  const url =
    Platform.OS === 'web'
      ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
      : 'https://api.openai.com/v1/chat/completions';

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (Platform.OS !== 'web') headers.Authorization = `Bearer ${OPENAI_API_KEY}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 200,
      temperature: 0.6,
    }),
  });

  const raw = await resp.text();
  if (!resp.ok) throw new Error(`NPC identity API ${resp.status}: ${raw.slice(0, 400)}`);

  const fallback: GeneratedNpcIdentity = {
    name: 'Guard',
    persona: 'A grounded, location-aware guard who speaks succinctly.',
    openingLine: 'Hi there. Anything I can help you with here?',
  };

  try {
    const data = raw ? JSON.parse(raw) : {};
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) return fallback;

    // 일부 응답이 ```json 코드블록을 포함할 수 있으므로 제거 후 파싱
    const cleaned = content
      .replace(/```json\s*/i, '')
      .replace(/```/g, '')
      .trim();

    // 중괄호 블록만 추출 (추가 텍스트 대비)
    const match = cleaned.match(/\{[\s\S]*\}/);
    const jsonText = match ? match[0] : cleaned;

    const parsed = JSON.parse(jsonText);
    return {
      name: parsed.name || fallback.name,
      persona: parsed.persona || fallback.persona,
      openingLine: parsed.openingLine || fallback.openingLine,
    };
  } catch (e) {
    console.warn('Failed to parse NPC identity, using fallback:', e);
    return fallback;
  }
}

export async function generateNpcReply(params: {
  encounter: EncounterDialog;
  turnIndex: number;
  playerText: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  locationContext?: EncounterLocationContext;
}): Promise<AiResult> {
  const { encounter, turnIndex, playerText, conversationHistory, locationContext } = params;

  // 첫 턴은 opening line 반환
  if (turnIndex === 0 && !locationContext) {
    return {
      npcText: encounter.openingLine,
    };
  }

  // Web: browser cannot call OpenAI directly (CORS + key exposure). Use local proxy.
  // Native: keep direct OpenAI call for MVP.
  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    console.warn('OpenAI API key not found, using fallback');
    return {
      npcText: "I'm sorry, I can't respond right now. (API key missing)",
    };
  }

  try {
    const visualSummary = (encounter.visualProps ?? [])
      .map((p) => {
        if (p.type === 'MENU') return `MENU: ${p.title}`;
        if (p.type === 'DOCUMENT') return `DOCUMENT: ${p.title}`;
        return `IMAGE${p.title ? `: ${p.title}` : ''}`;
      })
      .join(' | ');

    const locationSummary = formatLocationContext(locationContext);
    const locationLine = locationSummary
      ? `Location context: ${locationSummary}. Adjust your behavior to this setting. If your role is SECURITY, act as the kind of guard appropriate for this place (town gate, mall, office lobby, forest ranger, etc.) instead of assuming an airport unless the location clearly indicates one.`
      : 'Location context: unspecified. Avoid assuming an airport unless the topic explicitly involves one.';

    const systemPrompt = `You are ${encounter.npcName}.
Scenario title: ${encounter.title}.
Topic: ${encounter.topic}.
Persona: ${encounter.npcPersona}.
Visual context: ${visualSummary || 'none'}.
Default opening suggestion: ${encounter.openingLine}.
${locationLine}

Instructions:
1. Respond naturally as this character
2. Keep responses SHORT (1-2 sentences max)
3. Stay in character
 4. Be helpful for English learning
 5. ALWAYS add a learning tip on a new line starting with [TIP:] (e.g. correction, better phrasing, or one vocabulary note).
 6. You never hear or know about any private tutor conversations; reply as if those never happened.
 7. If the player asks a question, answer it directly and concretely; avoid generic greetings or small-talk.
 8. Keep sentences well-formed with normal punctuation.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory.map(h => ({ role: h.role, content: h.content })),
      {
        role: 'user',
        content:
          turnIndex === 0 && !playerText.trim()
            ? 'Player approaches you and wants to start a conversation. Start with a short, in-character opener that fits this location.'
            : playerText,
      },
    ];

    const url =
      Platform.OS === 'web'
        ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
        : 'https://api.openai.com/v1/chat/completions';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (Platform.OS !== 'web') {
      headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages,
        max_tokens: 150,
        temperature: 0.7,
      }),
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`Chat API error ${response.status}: ${raw.slice(0, 800)}`);
    }

    const data = raw ? JSON.parse(raw) : {};
    const fullResponse = data.choices?.[0]?.message?.content?.trim() || "I'm not sure what to say.";

    // Parse optional [TIP:] line
    const lines = fullResponse.split('\n').map((l: string) => l.trim()).filter(Boolean);
    const tipLineIndex = lines.findIndex((l: string) => l.startsWith('[TIP:'));
    if (tipLineIndex !== -1) {
      const tipLine = lines[tipLineIndex];
      const npcText = lines.slice(0, tipLineIndex).join(' ').trim() || fullResponse;
      const tutorFeedback = tipLine
        .replace(/^\[TIP:\s*/i, '')
        .replace(/\]$/i, '')
        .trim();
      return { npcText, tutorFeedback };
    }

    return { npcText: fullResponse, tutorFeedback: 'Try speaking a bit more clearly and slowly.' };
  } catch (error) {
    // Let the UI surface the real error (proxy unreachable, auth, quota, etc.)
    console.error('OpenAI API error:', error);
    throw error;
  }
}
