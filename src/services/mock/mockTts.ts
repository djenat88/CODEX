import * as Speech from 'expo-speech';

export async function mockSpeak(text: string): Promise<void> {
  await new Promise<void>((resolve) => {
    Speech.speak(text, {
      language: 'en-US',
      rate: 0.92,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => resolve(),
    });
  });
}

export function stopSpeaking(): void {
  Speech.stop();
}
