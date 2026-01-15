import AsyncStorage from '@react-native-async-storage/async-storage';

import { createDefaultBundle } from '../data/defaultContent';
import type { UgcBundle } from '../types/ugc';

const KEY = 'codex.ugc.bundle.v1';

export async function loadBundle(): Promise<UgcBundle> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) {
    const bundle = createDefaultBundle();
    await saveBundle(bundle);
    return bundle;
  }

  try {
    return JSON.parse(raw) as UgcBundle;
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
