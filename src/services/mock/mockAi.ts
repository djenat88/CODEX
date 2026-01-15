import type { EncounterDialog } from '../../types/ugc';
import { delay } from '../../utils/delay';

export type MockAiResult = {
  npcText: string;
  tutorFeedback?: string;
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function mockGenerateNpcReply(params: {
  encounter: EncounterDialog;
  turnIndex: number;
  playerText: string;
}): Promise<MockAiResult> {
  const { encounter, turnIndex, playerText } = params;
  await delay(900);

  // 아주 단순한 룰 기반(추후 서버/LLM으로 교체)
  const lower = playerText.toLowerCase();

  if (turnIndex === 0) {
    return {
      npcText: encounter.openingLine,
    };
  }

  if (lower.includes('how much') || lower.includes('price')) {
    return {
      npcText: 'A cheeseburger is $5.99. Would you like fries or a drink too?',
      tutorFeedback: "Tip: You can also say 'How much does the cheeseburger cost?'",
    };
  }

  if (lower.includes('combo')) {
    return {
      npcText: 'Great choice! One combo. Would you like that with Coke or Sprite?',
      tutorFeedback: "Nice! For extra politeness: 'Could I get a combo, please?'",
    };
  }

  if (lower.includes('cheeseburger')) {
    return {
      npcText: pick([
        'Sure! One cheeseburger. Anything else?',
        'You got it. One cheeseburger. Fries or a drink?',
      ]),
      tutorFeedback: "Pronunciation tip: stress 'CHEESE-bur-ger'.",
    };
  }

  if (lower.includes('fries') || lower.includes('soda') || lower.includes('drink')) {
    return {
      npcText: 'Perfect. That will be $8.48. For here or to go?',
      tutorFeedback: "Common phrase: 'For here, please' / 'To go, please'.",
    };
  }

  return {
    npcText: pick([
      'Sorry, could you say that again?',
      'Got it. Anything else today?',
      'Thanks! Would you like a drink with that?',
    ]),
    tutorFeedback: "Try a short sentence: 'One cheeseburger, please.'",
  };
}
