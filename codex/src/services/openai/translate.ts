import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export async function translateToKorean(params: { text: string }): Promise<string> {
  const { text } = params;
  const trimmed = text.trim();
  if (!trimmed) return '';

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    return '(번역 불가: API key missing)';
  }

  const systemPrompt = `You are a translation engine.
Translate the given English into natural Korean.
Rules:
- Output ONLY the Korean translation
- Keep tone polite but casual
- Do not add quotes or extra explanation`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: trimmed },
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
      max_tokens: 120,
      temperature: 0.2,
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Translate API error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  const out = (data.choices?.[0]?.message?.content ?? '').trim();
  return out;
}
