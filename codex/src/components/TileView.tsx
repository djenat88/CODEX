import React, { memo, useMemo } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';

import { TileDotView } from './TileDotView';
import { getTilePixelData } from '../data/tilePixelData';
import type { TileNeighbors } from '../data/tilePixelData';
import { getTileDataUrl } from '../utils/tileImageCache';

function tileFallbackColor(tileId: number): string {
  // 포켓몬 타일셋 PNG에서 추출한 실제 색상 기반
  if (tileId === 0) return '#D8E0E0'; // floor
  if (tileId === 1) return '#606078'; // wall
  if (tileId === 2) return '#4878D8'; // water
  if (tileId === 3) return '#78A860'; // grass
  if (tileId === 4) return '#78A860'; // flower
  if (tileId === 5) return '#609838'; // bush
  if (tileId === 6) return '#908888'; // rock
  if (tileId === 7) return '#78A860'; // tree
  if (tileId === 8) return '#C09060'; // door
  if (tileId === 9) return '#4078B8'; // window
  if (tileId === 10) return '#C09060'; // roof
  if (tileId === 11) return '#C09060'; // fence
  if (tileId === 12) return '#A8B8C8'; // house
  if (tileId === 13) return '#D0C080'; // shop
  if (tileId === 14) return '#D0C080'; // school
  if (tileId === 15) return '#78A860'; // park
  if (tileId === 90) return '#C0B048'; // dirt path
  if (tileId === 91) return '#787880'; // stone floor
  if (tileId === 92) return '#D8E0E0'; // chair
  if (tileId === 93) return '#C0B048'; // dirt
  return '#D8E0E0'; // default floor
}

const P = {
  // 포켓몬 스타일 밝은 그린
  g1: '#7BC850',
  g2: '#6AB040',
  g3: '#5A9C30',
  g4: '#4A8820',
  edge: '#4A8820',
  white: '#ffffff',
  yellow: '#ffd34a',
  pink: '#ff7aa2',
  rock1: '#D4D8E0',
  rock2: '#B8BFC8',
  rock3: '#9CA3AF',
} as const;

const PATTERN_SIZE = 8;

function baseGrass(v: number): string[] {
  // Mostly single-tone grass with sparse accents for natural tiling.
  const out: string[] = [];
  for (let y = 0; y < PATTERN_SIZE; y++) {
    for (let x = 0; x < PATTERN_SIZE; x++) {
      const n = (x * 7 + y * 11 + v * 5) % 41;
      const c = n === 0 ? P.g2 : n === 21 ? P.g3 : P.g1;
      out.push(c);
    }
  }

  // Bottom edge
  for (let x = 0; x < PATTERN_SIZE; x++) {
    if ((x + v) % 2 === 0) out[(PATTERN_SIZE - 1) * PATTERN_SIZE + x] = P.edge;
  }
  return out;
}

function grassPattern(tileId: number): string[] {
  const variant = tileId === 3 ? 0 : tileId === 4 ? 1 : tileId === 5 ? 2 : 3;
  const p = baseGrass(variant);

  // Add coarse details per variant (positions are in 8x8 space).
  if (variant === 0) {
    // white flowers
    p[2 * 8 + 2] = P.white;
    p[2 * 8 + 3] = P.white;
    p[3 * 8 + 2] = P.white;
    p[3 * 8 + 3] = P.yellow;
    p[4 * 8 + 5] = P.white;
    p[4 * 8 + 6] = P.white;
    p[5 * 8 + 5] = P.white;
    p[5 * 8 + 6] = P.yellow;
  } else if (variant === 1) {
    // taller grass + pink dots
    p[1 * 8 + 6] = P.g4;
    p[2 * 8 + 6] = P.g4;
    p[3 * 8 + 7] = P.g3;
    p[2 * 8 + 5] = P.pink;
    p[3 * 8 + 4] = P.pink;
  } else if (variant === 2) {
    // bush blob on left
    for (let y = 2; y <= 6; y++) {
      for (let x = 0; x <= 3; x++) {
        if ((x - 1) * (x - 1) + (y - 4) * (y - 4) <= 6) p[y * 8 + x] = P.g4;
      }
    }
    p[5 * 8 + 6] = P.white;
    p[5 * 8 + 7] = P.white;
    p[6 * 8 + 6] = P.white;
    p[6 * 8 + 7] = P.yellow;
  } else {
    // rock blob + yellow flowers
    p[3 * 8 + 2] = P.rock2;
    p[3 * 8 + 3] = P.rock1;
    p[3 * 8 + 4] = P.rock2;
    p[4 * 8 + 2] = P.rock3;
    p[4 * 8 + 3] = P.rock2;
    p[4 * 8 + 4] = P.rock3;
    p[5 * 8 + 3] = P.rock2;

    p[5 * 8 + 6] = P.yellow;
    p[5 * 8 + 7] = P.yellow;
    p[6 * 8 + 6] = P.yellow;
    p[6 * 8 + 7] = P.yellow;
  }

  return p;
}

export const TileView = memo(function TileView({
  tileId,
  size,
  neighbors,
}: {
  tileId: number;
  size: number;
  neighbors?: TileNeighbors;
}) {
  // Performance note:
  // On native (Expo Go), rendering a 16x16 pixel tile as 256 <View> elements per tile
  // becomes extremely expensive when multiplied by the viewport tile count.
  // For now, keep native tiles lightweight (solid fill). Web keeps pixel-art rendering.
  if (Platform.OS !== 'web') {
    return <View style={[styles.root, { width: size, height: size, backgroundColor: tileFallbackColor(tileId) }]} />;
  }

  const data = neighbors ? getTilePixelData(tileId, { neighbors }) : getTilePixelData(tileId);
  if (data) {
    const uri = getTileDataUrl({ tileId, pixels: data.pixels, palette: data.palette });
    if (uri) {
      return (
        <Image
          source={{ uri }}
          style={{ width: size, height: size, imageRendering: 'pixelated' } as any}
          resizeMode="cover"
        />
      );
    }
    return <TileDotView pixels={data.pixels} palette={data.palette} pixelSize={size / 16} />;
  }

  const shouldRenderGrass = tileId === 3 || tileId === 4 || tileId === 5 || tileId === 6;
  const pattern = useMemo(() => (shouldRenderGrass ? grassPattern(tileId) : null), [shouldRenderGrass, tileId]);

  if (!pattern) {
    return <View style={[styles.root, { width: size, height: size, backgroundColor: tileFallbackColor(tileId) }]} />;
  }

  const px = size / PATTERN_SIZE;

  return (
    <View style={[styles.root, { width: size, height: size, backgroundColor: tileFallbackColor(tileId) }]}>
      {Array.from({ length: PATTERN_SIZE }, (_, y) => (
        <View key={y} style={{ flexDirection: 'row' }}>
          {Array.from({ length: PATTERN_SIZE }, (_, x) => (
            <View
              key={x}
              style={{
                width: px,
                height: px,
                backgroundColor: pattern[y * PATTERN_SIZE + x] ?? 'transparent',
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { overflow: 'hidden' },
});
