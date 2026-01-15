import { useCallback, useEffect, useMemo, useState } from 'react';

import type { EncounterDialog, ScenePortal, UgcBundle, UgcMap, UgcNpc } from '../types/ugc';
import { loadBundle, resetBundleToDefault, saveBundle } from '../storage/ugcStorage';

export function useUgcLibrary() {
  const [bundle, setBundle] = useState<UgcBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const loaded = await loadBundle();
      setBundle(loaded);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateEncounter = useCallback(
    async (updated: EncounterDialog) => {
      if (!bundle) return;
      const next: UgcBundle = {
        ...bundle,
        encounters: bundle.encounters.map((e) => (e.id === updated.id ? updated : e)),
      };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const updateMap = useCallback(
    async (updated: UgcMap) => {
      if (!bundle) return;
      const next: UgcBundle = {
        ...bundle,
        maps: bundle.maps.map((m) => (m.id === updated.id ? updated : m)),
      };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const upsertPortal = useCallback(
    async (portal: ScenePortal) => {
      if (!bundle) return;
      const prev = bundle.portals ?? [];
      const exists = prev.some((p) => p.id === portal.id);
      const nextPortals = exists ? prev.map((p) => (p.id === portal.id ? portal : p)) : [...prev, portal];
      const next: UgcBundle = { ...bundle, portals: nextPortals };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const removePortal = useCallback(
    async (portalId: string) => {
      if (!bundle) return;
      const prev = bundle.portals ?? [];
      const next: UgcBundle = { ...bundle, portals: prev.filter((p) => p.id !== portalId) };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const upsertNpc = useCallback(
    async (npc: UgcNpc) => {
      if (!bundle) return;
      const exists = bundle.npcs.some((n) => n.id === npc.id);
      const nextNpcs = exists ? bundle.npcs.map((n) => (n.id === npc.id ? npc : n)) : [...bundle.npcs, npc];
      const next: UgcBundle = { ...bundle, npcs: nextNpcs };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const removeNpc = useCallback(
    async (npcId: string) => {
      if (!bundle) return;
      const next: UgcBundle = { ...bundle, npcs: bundle.npcs.filter((n) => n.id !== npcId) };
      setBundle(next);
      await saveBundle(next);
    },
    [bundle]
  );

  const resetDefault = useCallback(async () => {
    const next = await resetBundleToDefault();
    setBundle(next);
  }, []);

  const encountersById = useMemo(() => {
    const map = new Map<string, EncounterDialog>();
    for (const e of bundle?.encounters ?? []) map.set(e.id, e);
    return map;
  }, [bundle]);

  return {
    bundle,
    isLoading,
    error,
    refresh,
    resetDefault,
    updateEncounter,
    updateMap,
    upsertPortal,
    removePortal,
    upsertNpc,
    removeNpc,
    encountersById,
  };
}
