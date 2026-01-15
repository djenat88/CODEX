import type { EncounterDialog, UgcBundle, UgcMap, UgcNpc, UgcScene } from '../types/ugc';

export const DEFAULT_ENCOUNTER_ID = 'encounter_burger_1';
export const DEFAULT_SCENE_ID = 'scene_overworld_1';
export const DEFAULT_INDOOR_SCENE_ID = 'scene_burger_shop_1';

export function createDefaultBundle(): UgcBundle {
  const map: UgcMap = {
    id: 'map_overworld_1',
    name: 'Starter Town',
    width: 10,
    height: 10,
    tiles: Array.from({ length: 100 }, () => 0),
  };

  const indoorMap: UgcMap = {
    id: 'map_indoor_burger_1',
    name: 'Burger Shop',
    width: 7,
    height: 7,
    tiles: Array.from({ length: 49 }, (_, idx) => {
      const x = idx % 7;
      const y = Math.floor(idx / 7);
      // 테두리는 벽(1), 내부는 바닥(0)
      if (x === 0 || y === 0 || x === 6 || y === 6) return 1;
      return 0;
    }),
  };

  const scene: UgcScene = {
    id: DEFAULT_SCENE_ID,
    name: 'Starter Town (Overworld)',
    type: 'OVERWORLD',
    mapId: map.id,
  };

  const indoorScene: UgcScene = {
    id: DEFAULT_INDOOR_SCENE_ID,
    name: 'Burger Shop (Indoor)',
    type: 'INDOOR',
    mapId: indoorMap.id,
  };

  const encounter: EncounterDialog = {
    id: DEFAULT_ENCOUNTER_ID,
    title: 'Burger Shop Order',
    language: 'en',
    topic: 'Ordering food',
    openingLine: 'Hi! What can I get for you today?',
    npcName: 'Clerk',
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

  const npc: UgcNpc = {
    id: 'npc_clerk_1',
    name: 'Clerk',
    role: 'CLERK',
    sceneId: indoorScene.id,
    x: 3,
    y: 2,
    encounterId: encounter.id,
  };

  const portals = [
    {
      id: 'portal_overworld_to_burger_1',
      label: 'Enter Burger Shop',
      fromSceneId: scene.id,
      fromX: 2,
      fromY: 2,
      toSceneId: indoorScene.id,
      toX: 3,
      toY: 5,
    },
    {
      id: 'portal_burger_to_overworld_1',
      label: 'Exit',
      fromSceneId: indoorScene.id,
      fromX: 3,
      fromY: 6,
      toSceneId: scene.id,
      toX: 2,
      toY: 3,
    },
  ];

  return {
    version: 1,
    maps: [map, indoorMap],
    scenes: [scene, indoorScene],
    npcs: [npc],
    encounters: [encounter],
    portals,
  };
}
