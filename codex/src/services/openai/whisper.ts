import { Platform } from 'react-native';

import { getOpenAiProxyBaseUrl } from './proxyBaseUrl';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export type SttLanguage = 'en' | 'ko' | 'auto';

export async function transcribeAudio(
  audioUri: string,
  opts?: {
    language?: SttLanguage;
  }
): Promise<string> {
  // Web: use proxy (no direct OpenAI calls from browser)
  // Native: requires API key in the app env for MVP
  if (Platform.OS !== 'web' && !OPENAI_API_KEY) {
    console.warn('OpenAI API key not found for Whisper');
    return 'API key missing';
  }

  try {
    if (Platform.OS === 'web') {
      const OPENAI_PROXY_URL = getOpenAiProxyBaseUrl();
      // Fast sanity check: proxy reachable?
      const healthUrl = `${OPENAI_PROXY_URL}/health`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      try {
        const r = await fetch(healthUrl, { signal: controller.signal });
        if (!r.ok) throw new Error(`health ${r.status}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new Error(
          `OpenAI proxy not reachable at ${OPENAI_PROXY_URL}. Start it with \'npm run proxy\'. If you're opening the app from a phone/other PC, set EXPO_PUBLIC_OPENAI_PROXY_URL to http://<YOUR_PC_IP>:8787, or open the web URL with ?proxy=<PROXY_URL>. (${msg})`
        );
      } finally {
        clearTimeout(timer);
      }
    }

    // Get audio blob
    let blob: Blob;
    if (Platform.OS === 'web') {
      // Web: use blob cache (recording stores under a stable key like web-audio:...)
      const cache = (window as any).__EXPO_AUDIO_BLOB_CACHE;
      if (cache && cache[audioUri]) {
        blob = cache[audioUri];
      } else {
        // Avoid fetch(blob:...) which can fail under some RN-web setups.
        throw new Error('Missing audio blob cache (web). Please record again.');
      }
    } else {
      // Native: read from file system
      const response = await fetch(audioUri);
      blob = await response.blob();
    }

    // Create FormData
    const extFromType = (type: string | undefined) => {
      const t = (type ?? '').toLowerCase();
      if (t.includes('webm')) return 'webm';
      if (t.includes('wav')) return 'wav';
      if (t.includes('mpeg') || t.includes('mp3')) return 'mp3';
      if (t.includes('mp4') || t.includes('m4a')) return 'm4a';
      return Platform.OS === 'web' ? 'webm' : 'wav';
    };
    const filename = `audio.${extFromType((blob as any)?.type)}`;
    const formData = new FormData();
    formData.append('file', blob, filename);
    formData.append('model', 'gpt-4o-mini-transcribe');
    const lang = opts?.language ?? 'en';
    if (lang !== 'auto') {
      formData.append('language', lang);
    }

    // Call Whisper API (web uses proxy)
    const url =
      Platform.OS === 'web'
        ? `${getOpenAiProxyBaseUrl()}/api/openai/transcriptions`
        : 'https://api.openai.com/v1/audio/transcriptions';

    const headers: Record<string, string> = {};
    if (Platform.OS !== 'web') {
      headers.Authorization = `Bearer ${OPENAI_API_KEY}`;
    }

    let whisperResponse: Response;
    try {
      whisperResponse = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
      });
    } catch (e) {
      // Network-level failure (proxy not reachable, mixed content, etc.)
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Whisper request failed to ${url}: ${msg}`);
    }

    const raw = await whisperResponse.text();
    if (!whisperResponse.ok) {
      throw new Error(`Whisper API error ${whisperResponse.status} (${url}): ${raw.slice(0, 800)}`);
    }

    const data = raw ? JSON.parse(raw) : {};
    return data.text || 'Could not transcribe audio';
  } catch (error) {
    console.error('Whisper API error:', error);
    throw error;
  } finally {
    if (Platform.OS === 'web') {
      const cache = (window as any).__EXPO_AUDIO_BLOB_CACHE;
      if (cache && cache[audioUri]) delete cache[audioUri];
    }
  }
}
