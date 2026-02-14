import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export async function generateNpcPortraitImage(params: {
  npcName: string;
  npcRole: string;
  npcPersona: string;
  topic: string;
}): Promise<string | null> {
  const { npcName, npcRole, npcPersona, topic } = params;

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    console.warn('OpenAI API key not found for image generation');
    return null;
  }

  const prompt = `Create a friendly, stylized pixel-art portrait (head and shoulders) of a character.
Character name: ${npcName}.
Role: ${npcRole}.
Persona: ${npcPersona}.
Scenario topic: ${topic}.
Style: retro game pixel art, clean outline, simple shading, plain dark background.
Mood: approachable, expressive, in-character.
No text, no logos, no watermark.`;

  const url =
    Platform.OS === 'web'
      ? `${getOpenAiProxyBaseUrl()}/api/openai/images`
      : 'https://api.openai.com/v1/images/generations';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (Platform.OS !== 'web') {
    headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'gpt-image-1',
        prompt,
        size: 'auto',
        n: 1,
      }),
      signal: controller.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`Image API error ${response.status}: ${raw.slice(0, 800)}`);
    }

    const data = raw ? JSON.parse(raw) : {};
    const first = data?.data?.[0];
    const b64 = first?.b64_json ?? first?.b64;
    if (b64) return `data:image/png;base64,${b64}`;
    const urlOut = first?.url;
    if (typeof urlOut === 'string' && urlOut) return urlOut;
    return null;
  } catch (e) {
    console.warn('Portrait generation failed:', e);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
