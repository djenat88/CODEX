import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Canvas, Rect } from '@shopify/react-native-skia';

import type { UgcMap } from '../types/ugc';

export type SkiaTileMapViewProps = {
  map: UgcMap;
  camera: { x: number; y: number };
  viewTilesW: number;
  viewTilesH: number;
  tileSizePx: number;
  npcByPos?: Map<string, unknown>;
  portalByPos?: Map<string, unknown>;
  player?: { x: number; y: number };
};

function tileFill(tileId: number): string {
  // 포켓몬 타일셋 PNG에서 추출한 실제 색상 기반 팔레트
  if (tileId < 0) return '#1a1a2e'; // void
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
  if (tileId === 90 || tileId === 93) return '#C0B048'; // dirt
  if (tileId === 91) return '#787880'; // stone
  if (tileId === 92) return '#D8E0E0'; // chair
  return '#D8E0E0'; // default floor
}

export const SkiaTileMapView = memo(function SkiaTileMapView(props: SkiaTileMapViewProps) {
  const { map, camera, viewTilesW, viewTilesH, tileSizePx, npcByPos, portalByPos, player } = props;

  const widthPx = viewTilesW * tileSizePx;
  const heightPx = viewTilesH * tileSizePx;

  const rects = useMemo(() => {
    const out: Array<{ x: number; y: number; w: number; h: number; color: string; key: string }> = [];

    for (let vy = 0; vy < viewTilesH; vy += 1) {
      for (let vx = 0; vx < viewTilesW; vx += 1) {
        const x = camera.x + vx;
        const y = camera.y + vy;
        const inBounds = x >= 0 && y >= 0 && x < map.width && y < map.height;
        const idx = inBounds ? y * map.width + x : -1;
        const tileId = inBounds ? (map.tiles[idx] ?? 0) : -1;

        const hasNpc = npcByPos ? npcByPos.has(`${x},${y}`) : false;
        const hasPortal = portalByPos ? portalByPos.has(`${x},${y}`) : false;
        const isPlayer = player ? player.x === x && player.y === y : false;

        let color = tileFill(tileId);
        if (hasPortal) color = '#3B2B80';
        if (hasNpc) color = '#2B6A55';
        if (isPlayer) color = '#FFFFFF';

        out.push({
          key: `${vx},${vy}`,
          x: vx * tileSizePx,
          y: vy * tileSizePx,
          w: tileSizePx,
          h: tileSizePx,
          color,
        });
      }
    }

    return out;
  }, [camera.x, camera.y, map.height, map.tiles, map.width, npcByPos, player, portalByPos, tileSizePx, viewTilesH, viewTilesW]);

  return (
    <View style={[styles.root, { width: widthPx, height: heightPx }]} pointerEvents="none">
      <Canvas style={{ width: widthPx, height: heightPx }}>
        {rects.map((r) => (
          <Rect key={r.key} x={r.x} y={r.y} width={r.w} height={r.h} color={r.color} />
        ))}
      </Canvas>
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
});
