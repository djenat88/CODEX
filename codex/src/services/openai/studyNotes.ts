import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

const STUDY_MODEL =
  process.env.EXPO_PUBLIC_OPENAI_MODEL_STUDY ||
  process.env.EXPO_PUBLIC_OPENAI_MODEL ||
  'gpt-4o-mini';

export type StudyItem = {
  type: 'word' | 'grammar';
  term: string;
  meaningKo: string;
  usageKo: string;
  exampleEn: string;
  importance: 1 | 2 | 3 | 4 | 5;
};

export type StudyNoteExtract = {
  words: StudyItem[];
  grammar: StudyItem[];
};

function safeJsonParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractJsonObject(raw: string): string {
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) return raw.slice(first, last + 1);
  return raw;
}

export async function extractStudyNotes(params: {
  bubbleText: string;
  conversationContext?: string;
}): Promise<StudyNoteExtract> {
  const bubbleText = params.bubbleText.trim();
  const ctx = (params.conversationContext ?? '').trim();
  if (!bubbleText) return { words: [], grammar: [] };

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    return {
      words: [],
      grammar: [
        {
          type: 'grammar',
          term: '(메모 생성 불가)',
          meaningKo: 'API key missing',
          usageKo: 'EXPO_PUBLIC_OPENAI_API_KEY가 없습니다.',
          exampleEn: '',
          importance: 1,
        },
      ],
    };
  }

  const systemPrompt = `You are an English conversation study assistant.
Return JSON ONLY matching this exact schema:
{
  "words": [{"type":"word","term":string,"meaningKo":string,"usageKo":string,"exampleEn":string,"importance":1|2|3|4|5}],
  "grammar": [{"type":"grammar","term":string,"meaningKo":string,"usageKo":string,"exampleEn":string,"importance":1|2|3|4|5}]
}

Rules:
- Output Korean explanations for meaningKo/usageKo.
- Extract from the bubbleText primarily; use conversationContext only to disambiguate meaning.
- Prefer practical spoken English. Importance=5 means very common in everyday conversation.
- Include up to 8 words/phrases and up to 6 grammar/expressions.
- Sort each list by importance desc.
- If bubbleText is Korean, still produce study items for what to say in English (use exampleEn).`; 

  const userPrompt = `bubbleText:\n${bubbleText}\n\nconversationContext (optional):\n${ctx || '(none)'}`;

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
      model: STUDY_MODEL,
      messages,
      max_tokens: 520,
      temperature: 0.2,
      response_format: { type: 'json_object' },
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Study extract error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  const content = String(data.choices?.[0]?.message?.content ?? '').trim();
  const parsed = safeJsonParse<StudyNoteExtract>(content) ?? safeJsonParse<StudyNoteExtract>(extractJsonObject(content));
  if (!parsed || !parsed.words || !parsed.grammar) {
    throw new Error(`Study extract: invalid JSON response (snippet: ${content.slice(0, 120) || 'empty'})`);
  }

  const normalize = (items: any[], type: 'word' | 'grammar') =>
    (Array.isArray(items) ? items : [])
      .map((it) => ({
        type,
        term: String(it?.term ?? '').trim(),
        meaningKo: String(it?.meaningKo ?? '').trim(),
        usageKo: String(it?.usageKo ?? '').trim(),
        exampleEn: String(it?.exampleEn ?? '').trim(),
        importance: (Number(it?.importance) as any) || 3,
      }))
      .filter((it) => it.term.length > 0)
      .slice(0, type === 'word' ? 10 : 8);

  return {
    words: normalize(parsed.words as any, 'word') as StudyItem[],
    grammar: normalize(parsed.grammar as any, 'grammar') as StudyItem[],
  };
}
