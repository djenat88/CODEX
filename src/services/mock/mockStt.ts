import { delay } from '../../utils/delay';

export async function mockSpeechToText(_audioUri: string): Promise<string> {
  // MVP: 실제 STT 대신 랜덤 문장
  await delay(800);
  const samples = [
    'One cheeseburger, please.',
    'Can I get a combo, please?',
    'I would like fries and a soda.',
    'How much is the cheeseburger?',
    'No onions, please.',
  ];
  return samples[Math.floor(Math.random() * samples.length)];
}
