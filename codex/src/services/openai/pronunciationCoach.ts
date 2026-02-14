import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export type PronunciationFeedback = {
  feedback: string; // short overall feedback
  tip: string; // one actionable tip
  score: number; // 0-100
  mimic: string; // corrected transcript / how to say it
};

export async function getPronunciationFeedback(params: {
  targetText: string;
  transcript: string;
}): Promise<PronunciationFeedback> {
  const targetText = params.targetText.trim();
  const transcript = params.transcript.trim();

  if (!targetText || !transcript) {
    throw new Error('Missing target or transcript for pronunciation check');
  }

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    throw new Error('API key missing for pronunciation feedback');
  }

  const systemPrompt = `You are a concise English pronunciation coach.
Return JSON ONLY in this shape:
{
  "feedback": string, // 1-2 sentences overall
  "tip": string, // one concrete mouth/intonation tip
  "score": number, // 0-100, higher is better
  "mimic": string // corrected transcript the learner should repeat
}
Rules:
- Be brief and specific.
- If pronunciation is very unclear, say which words are unclear.
- Keep mimic short (one sentence).
`;

  const userPrompt = `Target sentence:\n${targetText}\n\nLearner said:\n${transcript}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const url =
    Platform.OS === 'web'
      ? `${getOpenAiProxyBaseUrl()}/api/openai/chat`
      : 'https://api.openai.com/v1/chat/completions';

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (Platform.OS !== 'web') {
    headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages,
      max_tokens: 200,
      temperature: 0.2,
      response_format: { type: 'json_object' },
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Pronunciation coach error ${response.status}: ${raw.slice(0, 400)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  const content = String(data.choices?.[0]?.message?.content ?? '').trim();
  try {
    const parsed = JSON.parse(content) as PronunciationFeedback;
    return {
      feedback: parsed.feedback || 'Could not read feedback',
      tip: parsed.tip || 'Try speaking clearly and slowly.',
      score: typeof parsed.score === 'number' ? parsed.score : 60,
      mimic: parsed.mimic || targetText,
    };
  } catch (e) {
    throw new Error(`Pronunciation coach invalid JSON: ${content.slice(0, 200)}`);
  }
}
