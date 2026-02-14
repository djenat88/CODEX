import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderState = 'IDLE' | 'REQUESTING_PERMISSION' | 'RECORDING' | 'STOPPING' | 'ERROR';

export type RecordedAudio = {
  uri: string;
  sttKey?: string;
  size?: number;
  mimeType?: string;
};

export function usePttRecorder() {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastObjectUrlRef = useRef<string | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);

  const [state, setState] = useState<RecorderState>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const cleanup = useCallback(() => {
    if (autoStopTimerRef.current != null) {
      try {
        window.clearTimeout(autoStopTimerRef.current);
      } catch {
        // ignore
      }
      autoStopTimerRef.current = null;
    }

    if (recorderRef.current) {
      try {
        if (recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {
        // ignore
      }
      recorderRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }

    // Do not revoke lastObjectUrlRef here; it is used for playback.
    // We only revoke it on unmount or when a newer recording replaces it.

    chunksRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      cleanup();
      if (lastObjectUrlRef.current) {
        try {
          URL.revokeObjectURL(lastObjectUrlRef.current);
        } catch {
          // ignore
        }
        lastObjectUrlRef.current = null;
      }
    };
  }, [cleanup]);

  const ensurePermission = useCallback(async (): Promise<MediaStream> => {
    setError(null);

    // Reuse an existing live stream to avoid repeated permission prompts.
    const existing = streamRef.current;
    if (existing) {
      const hasLive = existing.getTracks().some((t) => t.readyState === 'live');
      if (hasLive) return existing;
      streamRef.current = null;
    }

    setState('REQUESTING_PERMISSION');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone is not supported in this browser');
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    return stream;
  }, []);

  const scheduleAutoStopStream = useCallback(() => {
    // Keep the mic stream warm briefly to prevent repeated permission prompts while iterating.
    // After inactivity, stop tracks to release the mic.
    if (autoStopTimerRef.current != null) {
      try {
        window.clearTimeout(autoStopTimerRef.current);
      } catch {
        // ignore
      }
      autoStopTimerRef.current = null;
    }

    autoStopTimerRef.current = window.setTimeout(() => {
      autoStopTimerRef.current = null;
      if (streamRef.current) {
        try {
          for (const track of streamRef.current.getTracks()) track.stop();
        } catch {
          // ignore
        }
        streamRef.current = null;
      }
    }, 30_000);
  }, []);

  const start = useCallback(async () => {
    if (state === 'RECORDING' || state === 'STOPPING') return;

    try {
      if (autoStopTimerRef.current != null) {
        try {
          window.clearTimeout(autoStopTimerRef.current);
        } catch {
          // ignore
        }
        autoStopTimerRef.current = null;
      }

      const stream = await ensurePermission();
      chunksRef.current = [];

      const pickMimeType = () => {
        const candidates = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/ogg;codecs=opus',
          'audio/ogg',
        ];
        for (const t of candidates) {
          try {
            if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) return t;
          } catch {
            // ignore
          }
        }
        return undefined;
      };

      const mimeType = pickMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onerror = () => {
        setError('Recording failed');
        setState('ERROR');
      };

      recorderRef.current = recorder;
      recorder.start();
      setState('RECORDING');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('ERROR');
      cleanup();
      throw e;
    }
  }, [cleanup, ensurePermission, state]);

  const stop = useCallback(async (): Promise<RecordedAudio> => {
    const recorder = recorderRef.current;
    if (!recorder) throw new Error('No active recording');
    if (recorder.state === 'inactive') throw new Error('No active recording');

    setState('STOPPING');

    try {
      const result = await new Promise<RecordedAudio>((resolve, reject) => {
        recorder.onstop = () => {
          try {
            const rawType = recorder.mimeType || 'audio/webm';
            const normalizedType = rawType.split(';')[0] || 'audio/webm';
            const blob = new Blob(chunksRef.current, { type: normalizedType });

            if (lastObjectUrlRef.current) URL.revokeObjectURL(lastObjectUrlRef.current);
            const url = URL.createObjectURL(blob);
            lastObjectUrlRef.current = url;

            const sttKey = `web-audio:${Date.now()}:${Math.random().toString(16).slice(2)}`;
            (window as any).__EXPO_AUDIO_BLOB_CACHE = (window as any).__EXPO_AUDIO_BLOB_CACHE || {};
            (window as any).__EXPO_AUDIO_BLOB_CACHE[sttKey] = blob;

            resolve({ uri: url, sttKey, size: blob.size, mimeType: normalizedType });
          } catch (err) {
            reject(err);
          }
        };

        try {
          recorder.stop();
        } catch (err) {
          reject(err);
        }
      });

      setState('IDLE');

      // Keep the mic stream for a short time to reduce repeated permission prompts.
      scheduleAutoStopStream();

      // Clear chunks/recorder but keep the playback URL alive.
      recorderRef.current = null;
      chunksRef.current = [];

      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('ERROR');
      cleanup();
      throw e;
    }
  }, [cleanup, scheduleAutoStopStream]);

  const resetError = useCallback(() => {
    setError(null);
    if (state === 'ERROR') setState('IDLE');
  }, [state]);

  return { state, error, start, stop, resetError };
}
