import { Platform } from 'react-native';
import * as Speech from 'expo-speech';

import { delay } from '../../utils/delay';

export async function mockSpeak(text: string): Promise<void> {
  // 웹에서는 Web Speech API 사용
  if (Platform.OS === 'web') {
    return new Promise<void>((resolve) => {
      if (!window.speechSynthesis) {
        console.warn('Web Speech API not supported');
        resolve();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.92;
      
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      
      window.speechSynthesis.speak(utterance);
      
      // Safety timeout
      setTimeout(() => resolve(), 8000);
    });
  }

  // 모바일: expo-speech 사용
  const done = new Promise<void>((resolve) => {
    Speech.speak(text, {
      language: 'en-US',
      rate: 0.92,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => resolve(),
    });
  });

  // Safety: some environments (especially web/dev) may not reliably fire callbacks.
  // We cap the waiting time so the UI doesn't stay locked in SPEAKING forever.
  await Promise.race([done, delay(8000)]);
}

export function stopSpeaking(): void {
  if (Platform.OS === 'web') {
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    return;
  }
  Speech.stop();
}
