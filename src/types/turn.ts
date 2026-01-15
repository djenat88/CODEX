export type TurnState =
  | 'IDLE'
  | 'RECORDING'
  | 'RECORDED'
  | 'UPLOADING'
  | 'THINKING'
  | 'SPEAKING'
  | 'DONE'
  | 'ERROR';

export type TurnCard = {
  turnId: number;
  playerAudioUri?: string;
  playerTranscript?: string | null;
  npcText?: string | null;
  npcAudioUri?: string;
  state: TurnState;
  errorMessage?: string;
};
