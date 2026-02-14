import { Platform } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderState = 'IDLE' | 'REQUESTING_PERMISSION' | 'RECORDING' | 'STOPPING' | 'ERROR';

export type RecordedAudio = {
  uri: string;
  sttKey?: string;
  size?: number;
  mimeType?: string;
};

export function usePttRecorder() {
  const recordingRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastObjectUrlRef = useRef<string | null>(null);
  const [state, setState] = useState<RecorderState>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const cleanupWeb = useCallback(() => {
    chunksRef.current = [];
  }, []);

  const stopWebStream = useCallback(() => {
    if (!streamRef.current) return;
    for (const track of streamRef.current.getTracks()) track.stop();
    streamRef.current = null;
  }, []);

  const revokeLastObjectUrl = useCallback(() => {
    if (!lastObjectUrlRef.current) return;
    try {
      URL.revokeObjectURL(lastObjectUrlRef.current);
    } catch {
      // ignore
    }
    lastObjectUrlRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (Platform.OS === 'web') {
        cleanupWeb();
        stopWebStream();
        revokeLastObjectUrl();
      }
    };
  }, [cleanupWeb, revokeLastObjectUrl, stopWebStream]);

  const ensurePermission = useCallback(async () => {
    setError(null);
    setState('REQUESTING_PERMISSION');

    if (Platform.OS === 'web') {
      // Reuse an existing live stream to avoid repeated permission prompts.
      if (streamRef.current) {
        const hasLive = streamRef.current.getTracks().some((t) => t.readyState === 'live');
        if (hasLive) return;
        streamRef.current = null;
      }
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone is not supported in this browser');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      return;
    }

    const { Audio } = await import('expo-av');
    const current = await Audio.getPermissionsAsync();
    const perm = current.granted ? current : await Audio.requestPermissionsAsync();
    if (!perm.granted) throw new Error('Microphone permission denied');
  }, []);

  const start = useCallback(async () => {
    if (state === 'RECORDING' || state === 'STOPPING') return;

    try {
      await ensurePermission();

      if (Platform.OS === 'web') {
        const stream = streamRef.current;
        if (!stream) throw new Error('Microphone stream not available');

        // Clear old chunks. Do NOT stop stream here.
        cleanupWeb();
        chunksRef.current = [];

        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.onerror = () => {
          setError('Recording failed');
          setState('ERROR');
        };

        recordingRef.current = recorder;
        recorder.start();
        setState('RECORDING');
        return;
      }

      const { Audio } = await import('expo-av');

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });

      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();
      recordingRef.current = recording;
      setState('RECORDING');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('ERROR');
      recordingRef.current = null;
      if (Platform.OS === 'web') cleanupWeb();
      throw e;
    }
  }, [cleanupWeb, ensurePermission, state]);

  const stop = useCallback(async (): Promise<RecordedAudio> => {
    setState('STOPPING');

    try {
      if (Platform.OS === 'web') {
        const recorder: MediaRecorder | null = recordingRef.current;
        if (!recorder) throw new Error('No active recording');
        if (recorder.state === 'inactive') throw new Error('No active recording');

        const result = await new Promise<RecordedAudio>((resolve, reject) => {
          recorder.onstop = () => {
            try {
              const rawType = recorder.mimeType || 'audio/webm';
              const normalizedType = rawType.split(';')[0] || 'audio/webm';
              const blob = new Blob(chunksRef.current, { type: normalizedType });
              // Revoke previous URL (safe; it belongs to older recording)
              if (lastObjectUrlRef.current) {
                try {
                  URL.revokeObjectURL(lastObjectUrlRef.current);
                } catch {
                  // ignore
                }
              }
              const url = URL.createObjectURL(blob);
              lastObjectUrlRef.current = url;

              // Store blob in global cache for Whisper API using a stable, non-blob key.
              // This avoids any code path trying to fetch(blob:...) and hitting ERR_FILE_NOT_FOUND.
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

        recordingRef.current = null;
        setState('IDLE');
        // Do NOT revoke the object URL here; Whisper will read from cache/URL.
        // Also keep the stream alive so the browser doesn't tear down the recording context
        // before the blob URL is consumed.
        chunksRef.current = [];
        return result;
      }

      const recording: any = recordingRef.current;
      if (!recording) throw new Error('No active recording');

      await recording.stopAndUnloadAsync();
      const uri = recording.getURI?.();
      recordingRef.current = null;
      setState('IDLE');
      if (!uri) throw new Error('Recording URI not available');
      return { uri };
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('ERROR');
      recordingRef.current = null;
      if (Platform.OS === 'web') cleanupWeb();
      throw e;
    }
  }, [cleanupWeb]);

  const resetError = useCallback(() => {
    setError(null);
    if (state === 'ERROR') setState('IDLE');
  }, [state]);

  return { state, error, start, stop, resetError };
}
