import { useCallback, useEffect, useMemo, useState } from 'react';

import type { EncounterDialog, ScenePortal, UgcBundle, UgcMap, UgcNpc } from '../types/ugc';
import { loadBundle, resetBundleToDefault, saveBundle } from '../storage/ugcStorage';

let cachedBundle: UgcBundle | null = null;
let inflightLoad: Promise<UgcBundle> | null = null;
const cacheListeners = new Set<(b: UgcBundle) => void>();

// Debounced persistence to avoid jank from frequent full-bundle AsyncStorage writes
// (e.g. map editing / rapid NPC tweaks).
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSaveBundle: UgcBundle | null = null;
let pendingSaveResolvers: Array<(err?: unknown) => void> = [];
let isSaving = false;

function resolvePendingSaves(err?: unknown) {
  const resolvers = pendingSaveResolvers;
  pendingSaveResolvers = [];
  for (const r of resolvers) {
    try {
      r(err);
    } catch {
      // ignore
    }
  }
}

async function flushDebouncedSave(): Promise<void> {
  if (isSaving) return;
  if (!pendingSaveBundle) return;

  isSaving = true;
  try {
    // Capture the latest bundle and clear pending before writing.
    const toSave = pendingSaveBundle;
    pendingSaveBundle = null;
    await saveBundle(toSave);
    resolvePendingSaves();
  } catch (e) {
    resolvePendingSaves(e);
  } finally {
    isSaving = false;
    // If new changes arrived while saving, flush again without extra delay.
    if (pendingSaveBundle) {
      await flushDebouncedSave();
    }
  }
}

function saveBundleDebounced(next: UgcBundle, delayMs = 250): Promise<void> {
  pendingSaveBundle = next;

  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  const p = new Promise<void>((resolve, reject) => {
    pendingSaveResolvers.push((err) => {
      if (err) reject(err);
      else resolve();
    });
  });

  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushDebouncedSave();
  }, delayMs);

  return p;
}

function subscribeToCache(listener: (b: UgcBundle) => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

async function loadBundleCached(): Promise<UgcBundle> {
  if (cachedBundle) return cachedBundle;
  if (inflightLoad) return inflightLoad;
  inflightLoad = loadBundle()
    .then((b) => {
      updateCache(b);
      return cachedBundle!;
    })
    .finally(() => {
      inflightLoad = null;
    });
  return inflightLoad;
}

function updateCache(next: UgcBundle): void {
  cachedBundle = next;
  for (const fn of cacheListeners) {
    try {
      fn(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function useUgcLibrary() {
  const [bundle, setBundle] = useState<UgcBundle | null>(cachedBundle);
  const [isLoading, setIsLoading] = useState(!cachedBundle);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const loaded = await loadBundleCached();
      setBundle(loaded);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!cachedBundle) void refresh();
  }, [refresh]);

  // Keep all mounted consumers in sync with the global cache.
  // This fixes cases where a screen stays mounted under a modal, and would otherwise
  // keep rendering a stale bundle until a hard refresh.
  useEffect(() => {
    return subscribeToCache((next) => {
      setBundle(next);
      setIsLoading(false);
    });
  }, []);

  const updateEncounter = useCallback(
    async (updated: EncounterDialog) => {
      if (!bundle) return;
      const next: UgcBundle = {
        ...bundle,
        encounters: bundle.encounters.map((e) => (e.id === updated.id ? updated : e)),
      };
      setBundle(next);
      updateCache(next);
      await saveBundleDebounced(next);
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
      updateCache(next);
      await saveBundleDebounced(next);
    },
    [bundle]
  );

  const upsertPortal = useCallback(
    async (portal: ScenePortal) => {
      if (!bundle) return;
      const prev = bundle.portals ?? [];
      const exists = prev.some((p) => p.id === portal.id);
      const nextPortalsRaw = exists
        ? prev.map((p) => (p.id === portal.id ? portal : p))
        : [...prev, portal];
      // Enforce one portal per tile per scene to avoid ambiguous transitions.
      const nextPortals = nextPortalsRaw.filter(
        (p) =>
          p.id === portal.id ||
          p.fromSceneId !== portal.fromSceneId ||
          p.fromX !== portal.fromX ||
          p.fromY !== portal.fromY
      );
      const next: UgcBundle = { ...bundle, portals: nextPortals };
      setBundle(next);
      updateCache(next);
      await saveBundleDebounced(next);
    },
    [bundle]
  );

  const removePortal = useCallback(
    async (portalId: string) => {
      if (!bundle) return;
      const prev = bundle.portals ?? [];
      const next: UgcBundle = { ...bundle, portals: prev.filter((p) => p.id !== portalId) };
      setBundle(next);
      updateCache(next);
      await saveBundleDebounced(next);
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
      updateCache(next);
      await saveBundleDebounced(next);
    },
    [bundle]
  );

  const removeNpc = useCallback(
    async (npcId: string) => {
      if (!bundle) return;
      const next: UgcBundle = { ...bundle, npcs: bundle.npcs.filter((n) => n.id !== npcId) };
      setBundle(next);
      updateCache(next);
      await saveBundleDebounced(next);
    },
    [bundle]
  );

  const resetDefault = useCallback(async () => {
    const next = await resetBundleToDefault();
    setBundle(next);
    updateCache(next);
  }, []);

  const saveBundleDirectly = useCallback(
    async (next: UgcBundle) => {
      setBundle(next);
      updateCache(next);
      await saveBundle(next);
    },
    []
  );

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
    saveBundle: saveBundleDirectly,
  };
}
