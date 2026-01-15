import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderState = 'IDLE' | 'REQUESTING_PERMISSION' | 'RECORDING' | 'STOPPING' | 'ERROR';

export function usePttRecorder() {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastObjectUrlRef = useRef<string | null>(null);

  const [state, setState] = useState<RecorderState>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const cleanup = useCallback(() => {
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

    if (lastObjectUrlRef.current) {
      URL.revokeObjectURL(lastObjectUrlRef.current);
      lastObjectUrlRef.current = null;
    }

    chunksRef.current = [];
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const ensurePermission = useCallback(async (): Promise<MediaStream> => {
    setError(null);
    setState('REQUESTING_PERMISSION');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone is not supported in this browser');
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    return stream;
  }, []);

  const start = useCallback(async () => {
    if (state === 'RECORDING' || state === 'STOPPING') return;

    try {
      const stream = await ensurePermission();
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream);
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

  const stop = useCallback(async (): Promise<string> => {
    const recorder = recorderRef.current;
    if (!recorder) throw new Error('No active recording');
    if (recorder.state === 'inactive') throw new Error('No active recording');

    setState('STOPPING');

    try {
      const uri = await new Promise<string>((resolve, reject) => {
        recorder.onstop = () => {
          try {
            const blob = new Blob(chunksRef.current, {
              type: recorder.mimeType || 'audio/webm',
            });

            if (lastObjectUrlRef.current) URL.revokeObjectURL(lastObjectUrlRef.current);
            const url = URL.createObjectURL(blob);
            lastObjectUrlRef.current = url;
            resolve(url);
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
      cleanup();
      return uri;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('ERROR');
      cleanup();
      throw e;
    }
  }, [cleanup]);

  const resetError = useCallback(() => {
    setError(null);
    if (state === 'ERROR') setState('IDLE');
  }, [state]);

  return { state, error, start, stop, resetError };
}
