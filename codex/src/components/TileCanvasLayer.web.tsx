import React, { memo, useEffect, useRef } from 'react';
import { View } from 'react-native';

import type { UgcMap } from '../types/ugc';

export type TileCanvasLayerProps = {
  map: UgcMap;
  cameraBaseX: number;
  cameraBaseY: number;
  viewTilesW: number;
  viewTilesH: number;
  tileSizePx: number;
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

export const TileCanvasLayer = memo(function TileCanvasLayer(props: TileCanvasLayerProps) {
  const { map, cameraBaseX, cameraBaseY, viewTilesW, viewTilesH, tileSizePx } = props;

  const hostRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const widthPx = Math.max(1, Math.floor(viewTilesW * tileSizePx));
  const heightPx = Math.max(1, Math.floor(viewTilesH * tileSizePx));

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const host = hostRef.current as HTMLElement | null;
    if (!host) return;

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.left = '0px';
    canvas.style.top = '0px';
    canvas.style.width = `${widthPx}px`;
    canvas.style.height = `${heightPx}px`;
    (canvas.style as any).imageRendering = 'pixelated';

    host.style.position = 'relative';
    host.appendChild(canvas);
    canvasRef.current = canvas;

    return () => {
      canvas.remove();
      canvasRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (canvas.width !== widthPx) canvas.width = widthPx;
    if (canvas.height !== heightPx) canvas.height = heightPx;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, widthPx, heightPx);

    const mapW = map.width;
    const mapH = map.height;
    const tiles = map.tiles;

    for (let vy = 0; vy < viewTilesH; vy += 1) {
      for (let vx = 0; vx < viewTilesW; vx += 1) {
        const x = cameraBaseX + vx;
        const y = cameraBaseY + vy;
        const inBounds = x >= 0 && y >= 0 && x < mapW && y < mapH;
        const idx = inBounds ? y * mapW + x : -1;
        const tileId = inBounds ? (tiles[idx] ?? 0) : -1;

        ctx.fillStyle = tileFill(tileId);
        ctx.fillRect(vx * tileSizePx, vy * tileSizePx, tileSizePx, tileSizePx);
      }
    }
  }, [cameraBaseX, cameraBaseY, heightPx, map.height, map.tiles, map.width, tileSizePx, viewTilesH, viewTilesW, widthPx]);

  return <View ref={hostRef} style={{ width: widthPx, height: heightPx }} />;
});
