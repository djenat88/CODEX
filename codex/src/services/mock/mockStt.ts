import { transcribeAudio, type SttLanguage } from '../openai/whisper';

export async function mockSpeechToText(
  audioUri: string,
  opts?: {
    language?: SttLanguage;
  }
): Promise<string> {
  // Whisper API로 실제 음성 인식
  return transcribeAudio(audioUri, opts);
}
