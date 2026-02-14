import type { EncounterDialog, ScenePortal, UgcBundle, UgcMap, UgcNpc, UgcScene } from '../types/ugc';
import { generateBuildingInteriors } from '../services/map/autoMap';

export const DEFAULT_ENCOUNTER_ID = 'encounter_burger_1';
export const DEFAULT_SECURITY_ENCOUNTER_ID = 'encounter_security_1';
export const DEFAULT_SCENE_ID = 'scene_overworld_1';
export const DEFAULT_INDOOR_SCENE_ID = 'scene_burger_shop_1';

export function createDefaultBundle(): UgcBundle {
  const overworldMap: UgcMap = {
    id: 'map_overworld_1',
    name: 'Starter Town',
    width: 16,
    height: 12,
    // Grass tiles: 3~6 are treated as grass in tileColor(); use a single id for uniform fill.
    tiles: (() => {
      const w = 16;
      const h = 12;
      const tiles = Array.from({ length: w * h }, () => 3);

      // Dirt strip: (7,2)~(8,8)
      for (let y = 2; y <= 8; y += 1) {
        for (let x = 7; x <= 8; x += 1) {
          tiles[y * w + x] = 93;
        }
      }
      return tiles;
    })(),
    blockers: Array.from({ length: 16 * 12 }, () => false),
  };

  const overworldScene: UgcScene = {
    id: DEFAULT_SCENE_ID,
    name: 'Starter Town (Overworld)',
    type: 'OVERWORLD',
    mapId: overworldMap.id,
  };

  // Burger shop indoor map (simple room): walls around edges, door at bottom center.
  const burgerMapW = 10;
  const burgerMapH = 10;
  const burgerDoor = { x: 5, y: 9 };
  const burgerMapTiles: number[] = [];
  const burgerMapBlockers: boolean[] = [];
  for (let y = 0; y < burgerMapH; y += 1) {
    for (let x = 0; x < burgerMapW; x += 1) {
      const isEdge = x === 0 || y === 0 || x === burgerMapW - 1 || y === burgerMapH - 1;
      const isDoor = x === burgerDoor.x && y === burgerDoor.y;
      const tileId = isEdge && !isDoor ? 1 : 0; // wall / floor
      burgerMapTiles.push(tileId);
      burgerMapBlockers.push(isEdge && !isDoor);
    }
  }

  const burgerMap: UgcMap = {
    id: 'map_indoor_burger_1',
    name: 'Burger Shop',
    width: burgerMapW,
    height: burgerMapH,
    tiles: burgerMapTiles,
    blockers: burgerMapBlockers,
  };

  const burgerScene: UgcScene = {
    id: DEFAULT_INDOOR_SCENE_ID,
    name: 'Burger Shop (Indoor)',
    type: 'INDOOR',
    mapId: burgerMap.id,
  };

  // Default portals: Overworld door at (8,2) -> Burger Shop door at (5,9)
  const portals: ScenePortal[] = [
    {
      id: 'portal_overworld_to_burger_1',
      label: 'Burger Shop',
      kind: 'SHOP_DOOR',
      fromSceneId: overworldScene.id,
      fromX: 8,
      fromY: 2,
      toSceneId: burgerScene.id,
      toX: burgerDoor.x,
      toY: burgerDoor.y,
    },
    {
      id: 'portal_burger_to_overworld_1',
      label: 'Burger Shop',
      kind: 'SHOP_DOOR',
      fromSceneId: burgerScene.id,
      fromX: burgerDoor.x,
      fromY: burgerDoor.y,
      toSceneId: overworldScene.id,
      toX: 8,
      toY: 2,
    },
  ];

  const npcs: UgcNpc[] = [
    {
      id: 'npc_clerk_1',
      name: 'Clerk',
      role: 'CLERK',
      sceneId: burgerScene.id,
      x: 5,
      y: 5,
      encounterId: DEFAULT_ENCOUNTER_ID,
    },
  ];

  const encounter: EncounterDialog = {
    id: DEFAULT_ENCOUNTER_ID,
    title: 'Burger Shop Order',
    language: 'en',
    topic: 'Ordering food',
    openingLine: 'Hi! What can I get for you today?',
    npcName: 'Clerk',
    portraitImageUri: 'bundle:BURGER_CLERK',
    npcPersona:
      'You are a friendly burger shop clerk. Keep responses short and beginner-friendly. Ask one question at a time.',
    visualProps: [
      {
        type: 'MENU',
        title: 'MENU',
        lines: [
          'Cheeseburger - $5.99',
          'Fries - $2.49',
          'Soda - $1.99',
          'Combo (Burger+Fries+Soda) - $8.99',
        ],
      },
    ],
  };

  const securityEncounter: EncounterDialog = {
    id: DEFAULT_SECURITY_ENCOUNTER_ID,
    title: 'Local Security Check',
    language: 'en',
    topic: 'On-site security',
    openingLine: 'Hey there. What brings you here? Any issues I should know about?',
    npcName: 'Security',
    npcPersona:
      'You are a calm but alert location-aware security guard. Adapt to the exact place (town gate, shop, lobby, forest trail, etc.) and keep replies short, direct, and professional without assuming airports.',
    visualProps: [
      {
        type: 'MENU',
        title: 'Security Reminders',
        lines: [
          'State your purpose briefly',
          'Keep hands visible, stay calm',
          'Follow local rules of this area',
          'Report anything unusual',
        ],
      },
    ],
  };

  return {
    version: 1,
    maps: [overworldMap, burgerMap],
    scenes: [overworldScene, burgerScene],
    npcs,
    encounters: [encounter, securityEncounter],
    portals,
  };
}
