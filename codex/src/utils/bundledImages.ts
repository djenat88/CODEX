// Central mapping for "bundle:<key>" image URIs used in UGC content.
// Keep keys stable so saved bundles continue to work.

export function resolveBundledImageSource(imageUri?: string): any | null {
  if (!imageUri) return null;

  if (imageUri.startsWith('bundle:')) {
    const key = imageUri.slice('bundle:'.length);

    const bundleMap: Record<string, any> = {
      // NOTE: burger-clerk.png in this repo may not be a valid PNG for Metro.
      // Use a known-good bundled image to avoid Metro transform failures.
      BURGER_CLERK: require('../../assets/icon.png'),
      // Default player portrait. Teams can change this require() to point at a new
      // asset file (kept under version control) without changing any UGC data.
      PLAYER: require('../../assets/icon.png'),
      // Player appearance used specifically inside Encounter (chat) screens.
      // NOTE: 기존 경로(../../assets/player-encounter.png)는 실제 파일이 없어
      // 웹 번들 단계에서 white screen(번들 실패)을 유발했다.
      PLAYER_ENCOUNTER: require('../assets/sprites/player32.png'),
    };

    return bundleMap[key] ?? null;
  }

  return { uri: imageUri };
}
