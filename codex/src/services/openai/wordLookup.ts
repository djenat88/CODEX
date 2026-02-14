import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export async function lookupWord(params: { word: string; context: string }): Promise<string> {
  const word = params.word.trim();
  const context = params.context.trim();
  if (!word) return '';

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    return '(단어검색 불가: API key missing)';
  }

  const systemPrompt = `You are a Korean bilingual dictionary and usage tutor.
Return Korean output only.

Rules:
- Give 2-4 common meanings (Korean) as short bullets
- Then explain what the word/phrase means in THIS context using an explicit label:
  문맥 의미(이 말풍선에서는): ...
- If the selected text is not a single word, still try to explain the phrase
- Do not add quotes or extra preamble`;

  const userPrompt = `Selected: ${word}\nContext sentence: ${context || '(none)'}`;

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
      max_tokens: 240,
      temperature: 0.3,
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Word lookup error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  return (data.choices?.[0]?.message?.content ?? '').trim();
}
