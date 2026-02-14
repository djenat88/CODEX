import { Platform } from 'react-native';

function stripTrailingSlash(url: string) {
  return url.replace(/\/$/, '');
}

function readProxyFromQuery(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const v =
      params.get('proxy') ||
      params.get('openaiProxy') ||
      params.get('openai_proxy') ||
      params.get('openaiProxyUrl');
    if (!v) return null;
    const decoded = decodeURIComponent(v);
    if (!/^https?:\/\//i.test(decoded)) return null;
    return stripTrailingSlash(decoded);
  } catch {
    return null;
  }
}

/**
 * Returns the base URL for the local OpenAI proxy.
 *
 * Why this exists:
 * - On web, using `http://localhost:8787` breaks when you open the app from another device
 *   (phone/teammate) because "localhost" points to that device, not your dev machine.
 */
export function getOpenAiProxyBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_OPENAI_PROXY_URL;
  if (fromEnv && typeof fromEnv === 'string') return stripTrailingSlash(fromEnv);

  // Web: allow runtime override via query string.
  // Useful for Live Share / port-forwarding links where the proxy is not at <current-host>:8787.
  if (Platform.OS === 'web') {
    const fromQuery = readProxyFromQuery();
    if (fromQuery) return fromQuery;
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname;
    const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
    return `${protocol}://${host}:8787`;
  }

  return 'http://localhost:8787';
}
