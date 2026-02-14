export type Id = string;


export type TileId = number; // MVP: 0=ground,1=wall 등

export type UgcMap = {
  id: Id;
  name: string;
  width: number;
  height: number;
  tiles: TileId[]; // length = width*height
  // Optional collision mask (same length as tiles). true = blocked, visually transparent in game.
  blockers?: boolean[];
};

export type SceneType = 'OVERWORLD' | 'INDOOR' | 'ENCOUNTER';

export type UgcScene = {
  id: Id;
  name: string;
  type: SceneType;
  mapId?: Id;
  backgroundImageUri?: string; // MVP: 선택
};

export type NpcRole = 'CLERK' | 'SECURITY' | 'FRIEND' | 'TUTOR' | 'OTHER';

export type UgcNpc = {
  id: Id;
  name: string;
  role: NpcRole;
  spriteUri?: string; // Optional sprite image (URL or 'bundle:<key>')
  sceneId: Id;
  x: number;
  y: number;
  encounterId?: Id; // 접촉/상호작용 시 시작할 대화
};

export type VisualProp =
  | { type: 'MENU'; title: string; lines: string[] }
  | { type: 'DOCUMENT'; title: string; body: string }
  | { type: 'IMAGE'; title?: string; imageUri: string };

export type EncounterDialog = {
  id: Id;
  title: string;
  language: 'en'; // MVP: 고정
  topic: string;
  openingLine: string;
  npcName: string;
  npcPersona: string;
  portraitImageUri?: string; // Optional portrait image (URL or 'bundle:<key>')
  visualProps?: VisualProp[];
};

export type PortalKind = 'VORTEX' | 'DOOR' | 'SHOP_DOOR';

export type ScenePortal = {
  id: Id;
  label: string;
  kind?: PortalKind;
  fromSceneId: Id;
  fromX: number;
  fromY: number;
  toSceneId: Id;
  toX: number;
  toY: number;
};

export type TrashedWorld = {
  id: Id;
  deletedAt: number;
  scene: UgcScene;
  map?: UgcMap;
  npcs: UgcNpc[];
  portals: ScenePortal[];
};

export type UgcTrash = {
  worlds: TrashedWorld[];
};

export type UgcBundle = {
  version: 1;
  maps: UgcMap[];
  scenes: UgcScene[];
  npcs: UgcNpc[];
  encounters: EncounterDialog[];
  portals?: ScenePortal[];
  trash?: UgcTrash;
};
