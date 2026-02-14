import type { EncounterLocationContext } from '../services/openai/chatgpt';

export type RootStackParamList = {
  Lobby: undefined;
  Game: { startSceneId?: string; startX?: number; startY?: number } | undefined;
  Encounter: {
    encounterId: string;
    reopenNote?: boolean;
    startMode?: 'npc' | 'player';
    locationContext?: EncounterLocationContext;
    // Conversation sessions (Kakao-style threads)
    conversationId?: string;
    conversationNpcId?: string;
    viewMode?: 'live' | 'history';
    // Continue a new live session using the specified history thread as memory/context.
    resumeFromConversationId?: string;
  };
  Editor: { selectedEncounterId?: string } | undefined;
  AiBuilder: undefined;
  GameHistory: undefined;
  MapEditor: { sceneId?: string } | undefined;
  Dimension: undefined;
  Conversations: { encounterId?: string; npcId?: string } | undefined;
  Art: undefined;
  CharacterCreator: undefined;
  Study: { fromNote?: boolean; encounterId?: string } | undefined;
};
