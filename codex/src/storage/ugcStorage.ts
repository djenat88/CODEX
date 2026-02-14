import AsyncStorage from '@react-native-async-storage/async-storage';

import { createDefaultBundle, DEFAULT_ENCOUNTER_ID, DEFAULT_SECURITY_ENCOUNTER_ID } from '../data/defaultContent';
import type { UgcBundle } from '../types/ugc';

// NOTE: Bump the storage key to force-reset older saved worlds.
// This keeps first-run onboarding consistent across devices (no legacy sample content).
const KEY = 'codex.ugc.bundle.v2';
const LEGACY_KEY = 'codex.ugc.bundle.v1';

export async function loadBundle(): Promise<UgcBundle> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) {
    // If an older bundle exists, remove it so we always start clean.
    try {
      const legacy = await AsyncStorage.getItem(LEGACY_KEY);
      if (legacy) {
        await AsyncStorage.removeItem(LEGACY_KEY);
      }
    } catch {
      // ignore
    }
    const bundle = createDefaultBundle();
    await saveBundle(bundle);
    return bundle;
  }

  try {
    const parsed = JSON.parse(raw) as UgcBundle;
    let needsSave = false;

    // Migration: ensure trash container exists (soft delete / recycle bin)
    if (!parsed.trash || !Array.isArray((parsed.trash as any).worlds)) {
      parsed.trash = { worlds: [] };
      needsSave = true;
    }

    // Migration: ensure portals field exists (for backward compatibility)
    if (!Array.isArray(parsed.portals)) {
      parsed.portals = [];
      needsSave = true;
    }

    // Migration: ensure Burger Shop indoor world + portals exist for everyone.
    // (Overworld door at (8,2) -> Burger Shop door at (5,9))
    const BURGER_SCENE_ID = 'scene_burger_shop_1';
    const BURGER_MAP_ID = 'map_indoor_burger_1';
    const overworldSceneId = 'scene_overworld_1';
    const overworldMapId = 'map_overworld_1';
    const burgerDoor = { x: 5, y: 9 };

    // Ensure indoor map exists
    const hasBurgerMap = (parsed.maps ?? []).some((m) => m?.id === BURGER_MAP_ID);
    if (!hasBurgerMap) {
      const w = 10;
      const h = 10;
      const tiles: number[] = [];
      const blockers: boolean[] = [];
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const isEdge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
          const isDoor = x === burgerDoor.x && y === burgerDoor.y;
          tiles.push(isEdge && !isDoor ? 1 : 0);
          blockers.push(isEdge && !isDoor);
        }
      }
      parsed.maps = [...(parsed.maps ?? []), { id: BURGER_MAP_ID, name: 'Burger Shop', width: w, height: h, tiles, blockers } as any];
      needsSave = true;
    }

    // Ensure indoor scene exists
    const hasBurgerScene = (parsed.scenes ?? []).some((s) => s?.id === BURGER_SCENE_ID);
    if (!hasBurgerScene) {
      parsed.scenes = [...(parsed.scenes ?? []), { id: BURGER_SCENE_ID, name: 'Burger Shop (Indoor)', type: 'INDOOR', mapId: BURGER_MAP_ID } as any];
      needsSave = true;
    }

    // Ensure portals exist (and normalize coords)
    const ensurePortal = (id: string, next: any) => {
      const idx = (parsed.portals ?? []).findIndex((p) => p?.id === id);
      if (idx === -1) {
        parsed.portals = [...(parsed.portals ?? []), next];
        needsSave = true;
        return;
      }
      const cur = (parsed.portals ?? [])[idx];
      const merged = { ...cur, ...next };
      const changed = JSON.stringify(cur) !== JSON.stringify(merged);
      if (changed) {
        parsed.portals = (parsed.portals ?? []).map((p, i) => (i === idx ? merged : p));
        needsSave = true;
      }
    };

    ensurePortal('portal_overworld_to_burger_1', {
      id: 'portal_overworld_to_burger_1',
      label: 'Burger Shop',
      kind: 'SHOP_DOOR',
      fromSceneId: overworldSceneId,
      fromX: 8,
      fromY: 2,
      toSceneId: BURGER_SCENE_ID,
      toX: burgerDoor.x,
      toY: burgerDoor.y,
    });
    ensurePortal('portal_burger_to_overworld_1', {
      id: 'portal_burger_to_overworld_1',
      label: 'Burger Shop',
      kind: 'SHOP_DOOR',
      fromSceneId: BURGER_SCENE_ID,
      fromX: burgerDoor.x,
      fromY: burgerDoor.y,
      toSceneId: overworldSceneId,
      toX: 8,
      toY: 2,
    });

    // Ensure a default clerk NPC exists in the burger shop
    const hasClerk = (parsed.npcs ?? []).some((n) => n?.id === 'npc_clerk_1');
    if (!hasClerk) {
      parsed.npcs = [
        ...(parsed.npcs ?? []),
        {
          id: 'npc_clerk_1',
          name: 'Clerk',
          role: 'CLERK',
          sceneId: BURGER_SCENE_ID,
          x: 5,
          y: 5,
          encounterId: DEFAULT_ENCOUNTER_ID,
        } as any,
      ];
      needsSave = true;
    }

    // Migration: ensure encounters include default/security templates and NPCs point to the right encounters by role
    const defaultBundle = createDefaultBundle();
    const encountersById = new Map<string, typeof parsed.encounters[number]>();
    for (const e of parsed.encounters ?? []) {
      if (e?.id) encountersById.set(e.id, e);
    }

    let encountersChanged = false;
    for (const e of defaultBundle.encounters) {
      if (!encountersById.has(e.id)) {
        parsed.encounters.push(e);
        encountersById.set(e.id, e);
        encountersChanged = true;
      }

      // Migration: keep the default clerk encounter portrait in sync.
      // Only fill when missing so user edits aren't overwritten.
      if (e.id === DEFAULT_ENCOUNTER_ID && encountersById.has(e.id)) {
        const current = encountersById.get(e.id)!;
        if (!(current as any).portraitImageUri && (e as any).portraitImageUri) {
          const refreshed = { ...current, portraitImageUri: (e as any).portraitImageUri };
          encountersById.set(e.id, refreshed);
          parsed.encounters = parsed.encounters.map((enc) => (enc.id === e.id ? (refreshed as any) : enc));
          encountersChanged = true;
        }
      }

      // If security encounter exists, refresh its persona/title/opening/visuals to the latest non-airport version
      if (e.id === DEFAULT_SECURITY_ENCOUNTER_ID && encountersById.has(e.id)) {
        const current = encountersById.get(e.id)!;
        const refreshed = {
          ...current,
          title: e.title,
          topic: e.topic,
          openingLine: e.openingLine,
          npcName: e.npcName,
          npcPersona: e.npcPersona,
          visualProps: e.visualProps,
          language: e.language,
        };
        encountersById.set(e.id, refreshed);
        parsed.encounters = parsed.encounters.map((enc) => (enc.id === e.id ? refreshed : enc));
        encountersChanged = true;
      }
    }

    // Fix NPC encounterId based on role
    const securityEncounterId = encountersById.get(DEFAULT_SECURITY_ENCOUNTER_ID)?.id;
    const clerkEncounterId = encountersById.get(DEFAULT_ENCOUNTER_ID)?.id ?? defaultBundle.encounters[0]?.id;

    let npcsChanged = false;
    parsed.npcs = (parsed.npcs ?? []).map((n) => {
      if (!n) return n;
      if (n.role === 'SECURITY' && securityEncounterId && n.encounterId !== securityEncounterId) {
        npcsChanged = true;
        return { ...n, encounterId: securityEncounterId };
      }
      if (n.role === 'CLERK' && clerkEncounterId && n.encounterId !== clerkEncounterId) {
        npcsChanged = true;
        return { ...n, encounterId: clerkEncounterId };
      }
      return n;
    });

    // Migration: ensure maps have blockers collision mask
    let mapsChanged = false;
    parsed.maps = (parsed.maps ?? []).map((m) => {
      if (!m) return m;
      const size = (m.width ?? 0) * (m.height ?? 0);
      const cur = Array.isArray(m.blockers) ? m.blockers : null;
      if (cur && cur.length === size) return m;
      mapsChanged = true;
      const next = Array.from({ length: size }, (_, i) => (cur ? !!cur[i] : false));
      return { ...m, blockers: next };
    });

    // Migration: keep the starter overworld map consistent for new-player onboarding.
    // We intentionally normalize the default starter map even if older bundles exist.
    // (If you want to keep user-authored edits, create a new map id instead.)
    const STARTER_MAP_ID = 'map_overworld_1';
    const STARTER_W = 16;
    const STARTER_H = 12;
    const STARTER_GRASS_TILE = 3;
    const STARTER_DIRT_TILE = 93;
    const starterIdx = (parsed.maps ?? []).findIndex((m) => m?.id === STARTER_MAP_ID);
    if (starterIdx !== -1) {
      const starter = parsed.maps[starterIdx]!;
      const size = STARTER_W * STARTER_H;

      const expectedTiles = Array.from({ length: size }, () => STARTER_GRASS_TILE);
      // Dirt strip: (7,2)~(8,8)
      for (let y = 2; y <= 8; y += 1) {
        for (let x = 7; x <= 8; x += 1) {
          expectedTiles[y * STARTER_W + x] = STARTER_DIRT_TILE;
        }
      }

      const needsNormalize =
        starter.width !== STARTER_W ||
        starter.height !== STARTER_H ||
        !Array.isArray(starter.tiles) ||
        starter.tiles.length !== size ||
        starter.tiles.some((t, i) => t !== expectedTiles[i]);

      if (needsNormalize) {
        mapsChanged = true;
        parsed.maps[starterIdx] = {
          ...starter,
          width: STARTER_W,
          height: STARTER_H,
          tiles: expectedTiles,
          blockers: Array.from({ length: size }, () => false),
        };
      }
    }

    if (needsSave || encountersChanged || npcsChanged || mapsChanged) {
      await saveBundle(parsed);
    }

    return parsed;
  } catch {
    const bundle = createDefaultBundle();
    await saveBundle(bundle);
    return bundle;
  }
}

export async function saveBundle(bundle: UgcBundle): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(bundle));
}

export async function resetBundleToDefault(): Promise<UgcBundle> {
  const bundle = createDefaultBundle();
  await saveBundle(bundle);
  return bundle;
}
