import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export type VoiceChatMessage = { role: 'user' | 'assistant'; content: string };

export async function generateVoiceChatReply(params: {
  messages: VoiceChatMessage[];
}): Promise<string> {
  const { messages } = params;

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    throw new Error('OpenAI API key not found');
  }

  const systemPrompt = `You are a friendly burger shop clerk taking orders.
The user is a customer.

Rules:
- Reply in English
- Keep it short and natural (1-2 sentences)
- Stay in the role of the clerk
- Ask simple follow-up questions to complete the order (size, drink, toppings, etc.)
- Do not add [TIP:] or extra formatting`;

  const body = {
    model: 'gpt-4o-mini',
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    max_tokens: 120,
    temperature: 0.7,
  };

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
    body: JSON.stringify(body),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Voice chat error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  return (data.choices?.[0]?.message?.content ?? '').trim() || "I'm not sure.";
}
