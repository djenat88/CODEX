import { Platform } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderState = 'IDLE' | 'REQUESTING_PERMISSION' | 'RECORDING' | 'STOPPING' | 'ERROR';

export function usePttRecorder() {
  const recordingRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastObjectUrlRef = useRef<string | null>(null);
  const [state, setState] = useState<RecorderState>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const cleanupWeb = useCallback(() => {
    if (lastObjectUrlRef.current) {
      URL.revokeObjectURL(lastObjectUrlRef.current);
      lastObjectUrlRef.current = null;
    }
    chunksRef.current = [];
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (Platform.OS === 'web') cleanupWeb();
    };
  }, [cleanupWeb]);

  const ensurePermission = useCallback(async () => {
    setError(null);
    setState('REQUESTING_PERMISSION');

    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone is not supported in this browser');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      return;
    }

    const { Audio } = await import('expo-av');
    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) throw new Error('Microphone permission denied');
  }, []);

  const start = useCallback(async () => {
    if (state === 'RECORDING' || state === 'STOPPING') return;

    try {
      await ensurePermission();

      if (Platform.OS === 'web') {
        const stream = streamRef.current;
        if (!stream) throw new Error('Microphone stream not available');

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

  const stop = useCallback(async (): Promise<string> => {
    setState('STOPPING');

    try {
      if (Platform.OS === 'web') {
        const recorder: MediaRecorder | null = recordingRef.current;
        if (!recorder) throw new Error('No active recording');
        if (recorder.state === 'inactive') throw new Error('No active recording');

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

        recordingRef.current = null;
        setState('IDLE');
        cleanupWeb();
        return uri;
      }

      const recording: any = recordingRef.current;
      if (!recording) throw new Error('No active recording');

      await recording.stopAndUnloadAsync();
      const uri = recording.getURI?.();
      recordingRef.current = null;
      setState('IDLE');
      if (!uri) throw new Error('Recording URI not available');
      return uri;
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
