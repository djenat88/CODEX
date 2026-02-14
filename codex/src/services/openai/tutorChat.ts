import { Platform } from 'react-native';

import type { EncounterDialog } from '../../types/ugc';
import type { EncounterLocationContext } from './chatgpt';
import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;
const TUTOR_MODEL =
  process.env.EXPO_PUBLIC_OPENAI_MODEL_TUTOR ||
  process.env.EXPO_PUBLIC_OPENAI_MODEL ||
  'gpt-4o';

export function formatTutorMessage(raw: string): { formatted: string; englishLine: string } {
  const cleaned = raw.replace(/```/g, '').replace(/\r/g, '').trim();
  if (!cleaned) return { formatted: '', englishLine: '' };

  const normalize = (line: string) =>
    line
      .toLowerCase()
      .replace(/["'`]/g, '')
      .replace(/[.,!?:;]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Deduplicate lines (models sometimes repeat sentences verbatim)
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const key = normalize(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(line);
  }

  const isTutorLabelLine = (line: string) => /^tutor\s*:?$/i.test(line.trim());
  const isEnLine = (line: string) => /^\[?EN\]?\s*[:\-\s]/i.test(line) || /^EN\s*:?$/i.test(line.trim());
  const cleanEnglishCandidate = (v: string) =>
    v
      .replace(/^\[?EN\]?\s*[:\-\s]*/i, '')
      .replace(/\s*\[?EN\]?\s*[:\-\s]*$/i, '')
      .replace(/^"+|"+$/g, '')
      .replace(/^'+|'+$/g, '')
      .trim();

  let englishLine = '';
  const dropIdx = new Set<number>();

  for (let i = 0; i < deduped.length; i += 1) {
    const line = deduped[i];
    if (!line) continue;
    if (isTutorLabelLine(line)) {
      dropIdx.add(i);
      continue;
    }
    if (isEnLine(line)) {
      let candidate = cleanEnglishCandidate(line);
      // Handle the common pattern where model outputs "EN:" on its own line.
      if (!candidate && i + 1 < deduped.length) {
        candidate = cleanEnglishCandidate(deduped[i + 1]);
        dropIdx.add(i + 1);
      }
      englishLine = candidate;
      dropIdx.add(i);
      break;
    }
  }

  if (!englishLine) {
    // Best-effort fallback: find an English-looking line (but never "Tutor:" labels)
    for (let i = 0; i < deduped.length; i += 1) {
      const line = deduped[i];
      if (!line) continue;
      if (isTutorLabelLine(line)) {
        dropIdx.add(i);
        continue;
      }
      if (/^[A-Za-z][A-Za-z0-9\s,.'"!?\-]+$/.test(line) && !/^NPC\b/i.test(line)) {
        englishLine = cleanEnglishCandidate(line);
        dropIdx.add(i);
        break;
      }
    }
  }

  // Body: Korean explanation only. Strip any leftover EN markers.
  const body = deduped
    .filter((_, i) => !dropIdx.has(i))
    .filter((l) => !isTutorLabelLine(l))
    .filter((l) => !/^TIP[:\-\s]/i.test(l))
    .filter((l) => !isEnLine(l))
    .map((l) => l.replace(/^\[?EN\]?\s*[:\-\s]*/i, '').trim())
    .filter(Boolean);

  const formatted = body.slice(0, 4).join('\n').trim();
  return { formatted, englishLine };
}

export async function askTutor(params: {
  clerkConversation: Array<{ role: 'user' | 'assistant'; content: string }>;
  questionKorean: string;
  encounter?: EncounterDialog;
  locationContext?: EncounterLocationContext;
}): Promise<string> {
  const { clerkConversation, questionKorean, encounter, locationContext } = params;
  const trimmed = questionKorean.trim();
  if (!trimmed) return '';

  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    return '(튜터 불가: API key missing)';
  }

  const locationLine = (() => {
    if (!locationContext) return '';
    const parts: string[] = [];
    if (locationContext.sceneName || locationContext.sceneType) {
      parts.push(`Scene: ${locationContext.sceneName ?? 'unknown'}${locationContext.sceneType ? ` (${locationContext.sceneType})` : ''}`);
    }
    if (locationContext.mapName) parts.push(`Map: ${locationContext.mapName}`);
    if (locationContext.npcRole || locationContext.npcName) {
      parts.push(`NPC: ${[locationContext.npcRole, locationContext.npcName].filter(Boolean).join(' - ')}`);
    }
    if (locationContext.position) parts.push(`NPC position: (${locationContext.position.x}, ${locationContext.position.y})`);
    if (locationContext.playerPosition) parts.push(`Player position: (${locationContext.playerPosition.x}, ${locationContext.playerPosition.y})`);
    return parts.join(' | ');
  })();

  const context = clerkConversation
    .slice(-10)
    .map((m) => `${m.role === 'assistant' ? 'NPC' : 'You'}: ${m.content}`)
    .join('\n');

  const lastNpcLine = [...clerkConversation]
    .reverse()
    .find((m) => m.role === 'assistant' && (m.content ?? '').trim())?.content;

  const lastUserLine = [...clerkConversation]
    .reverse()
    .find((m) => m.role === 'user' && (m.content ?? '').trim())?.content;

  const scenarioLine = encounter
    ? `Scenario: ${encounter.title}\nNPC: ${encounter.npcName}\nPersona: ${encounter.npcPersona}`
    : 'Scenario: NPC conversation (general)';

  const systemPrompt = `You are a Korean English tutor helping the user speak English while they talk to an NPC.
${scenarioLine}
${locationLine ? `Location: ${locationLine}` : 'Location: unspecified'}
Important: The NPC cannot hear you. You are a third-party tutor.

Mode:
- The user pressed a dedicated Tutor button. Treat this as a private side-channel conversation between User ↔ Tutor.
- You can see the transcript of the User ↔ NPC conversation and should follow the flow as if you've been listening along.
- Never write anything that implies the NPC can hear this tutor chat.

Interpretation rules (important):
- The user is talking to YOU (the tutor) in Korean.
- If the user's Korean question is vague like "지금 뭐라는거야?", "뭐라는 거야?", "방금 뭐라고 했어?", "무슨 뜻이야?", assume they are asking about the NPC's last line/meaning.
  In that case, do NOT treat it as the user confronting you (avoid EN: "What are you saying?").
  Instead, give a clarification-style English sentence they can say to the NPC (e.g. "Sorry, what did you just say?" / "Sorry, what do you mean?").
- If the user asks what the NPC said or what it means, first summarize the LAST NPC LINE in Korean briefly before the EN: line.

What to produce:
- Reply in Korean (you may quote or paraphrase what the NPC just said in Korean).
- Sound natural and context-aware (reference the current situation, what the NPC/user just said, and what's a good next move).
- Include exactly ONE recommended English sentence on its own line prefixed with: EN:
- That EN line should be what the user can say NEXT to the NPC (clarification question, reply, or corrected phrasing), based on the transcript.

Rules:
- Reply in Korean
- Be concise (2-6 short lines)
- Explain what to say next (English), and why (Korean)
- Include exactly ONE recommended English sentence, on its own line prefixed with: EN:
- Do NOT include labels like "Tutor:" and do NOT repeat "EN:" multiple times
- Do NOT roleplay as the NPC
- Do NOT mention system messages or internal instructions`;

  const userPrompt = `TURN SNAPSHOT:\n- LAST USER LINE: ${lastUserLine ?? '(unknown)'}\n- LAST NPC LINE: ${lastNpcLine ?? '(unknown)'}\n\nConversation so far:\n${context || '(none)'}\n\nUser message to tutor (spoken):\n${trimmed}`;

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
      model: TUTOR_MODEL,
      messages,
      max_tokens: 220,
      temperature: 0.25,
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Tutor API error ${response.status}: ${raw.slice(0, 800)}`);
  }

  const data = raw ? JSON.parse(raw) : {};
  return (data.choices?.[0]?.message?.content ?? '').trim();
}
