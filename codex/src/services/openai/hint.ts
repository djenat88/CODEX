import { Platform } from 'react-native';

import type { EncounterDialog } from '../../types/ugc';
import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export async function generateTutorHint(params: {
  encounter: EncounterDialog;
  lastNpcText: string;
  lastPlayerText?: string | null;
}): Promise<string> {
  const { encounter, lastNpcText, lastPlayerText } = params;

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    return '힌트를 불러올 수 없어요. (API key missing)';
  }

  const menuText = (encounter.visualProps ?? [])
    .filter((p): p is { type: 'MENU'; title: string; lines: string[] } => p.type === 'MENU')
    .map((m) => `${m.title}\n${m.lines.map((l) => `- ${l}`).join('\n')}`)
    .join('\n\n');

  const systemPrompt = `You are a Korean English tutor helping the player speak English.
Scenario: ${encounter.title}
NPC: ${encounter.npcName}
Persona: ${encounter.npcPersona}

Context (menu/props):
${menuText || '(none)'}

Rules:
- Suggest what the PLAYER should say next in English (1 sentence)
- Provide a Korean meaning/explanation (1 sentence)
- Optionally give one shorter alternative (English)
- Keep it short (max 3 lines)
- Do NOT roleplay as the NPC; be the tutor`;

  const userPrompt = `NPC just said:\n${lastNpcText}\n\nPlayer last said:\n${(lastPlayerText ?? '(none)').trim() || '(none)'}\n\nGive a helpful hint.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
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
      max_tokens: 160,
      temperature: 0.4,
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Hint API error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  const out = (data.choices?.[0]?.message?.content ?? '').trim();
  return out;
}
