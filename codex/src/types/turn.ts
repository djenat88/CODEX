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
  // Web STT uses a cache key rather than blob: URL to avoid ERR_FILE_NOT_FOUND.
  playerAudioSttKey?: string;
  playerTranscript?: string | null;
  npcText?: string | null;
  npcAudioUri?: string;
  state: TurnState;
  errorMessage?: string;
};
