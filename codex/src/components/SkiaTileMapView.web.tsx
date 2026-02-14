import React, { memo, useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';

import type { UgcMap } from '../types/ugc';
import { getTilePixelData } from '../data/tilePixelData';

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

// 타일의 "바닥" 배경색 (투명 픽셀 뒤에 보이는 색)
// 오브젝트 타일(나무, 바위, 덤불 등)은 잔디 위에 놓이므로 잔디색을 배경으로 사용
const GRASS_BG = '#78A860';
const FLOOR_BG = '#D8E0E0';

function tileBaseFill(tileId: number, isIndoor: boolean): string {
  if (tileId < 0) return '#1a1a2e'; // void
  // 실외 오브젝트: 잔디 배경 위에 그려짐
  if (tileId === 3 || tileId === 4 || tileId === 5 || tileId === 6 ||
      tileId === 7 || tileId === 11 || tileId === 15) return GRASS_BG;
  // 멀티타일 나무 파트 (100~103)
  if (tileId >= 100 && tileId <= 103) return GRASS_BG;
  // 멀티타일 큰 바위 파트 (110~113)
  if (tileId >= 110 && tileId <= 113) return GRASS_BG;
  // 실내 바닥
  if (tileId === 0) return isIndoor ? FLOOR_BG : GRASS_BG;
  if (tileId === 1) return '#606078'; // wall
  if (tileId === 2) return '#4878D8'; // water
  if (tileId === 8) return isIndoor ? FLOOR_BG : GRASS_BG; // door
  if (tileId === 9) return FLOOR_BG; // window
  if (tileId === 10) return '#C09060'; // roof
  if (tileId === 12) return '#A8B8C8'; // house
  if (tileId === 13) return '#D0C080'; // shop
  if (tileId === 14) return '#D0C080'; // school
  if (tileId === 90 || tileId === 93) return '#C0B048'; // dirt
  if (tileId === 91) return '#787880'; // stone
  if (tileId === 92) return FLOOR_BG; // chair
  return isIndoor ? FLOOR_BG : GRASS_BG;
}

// 16x16 픽셀 아트 타일을 캔버스에 그리기
const tileImageCache = new Map<number, HTMLCanvasElement>();

function getTileImage(tileId: number, tileSizePx: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  
  const cacheKey = tileId * 10000 + tileSizePx;
  const cached = tileImageCache.get(cacheKey);
  if (cached) return cached;

  const data = getTilePixelData(tileId);
  if (!data || !data.pixels || data.pixels.length < 256) return null;

  const canvas = document.createElement('canvas');
  canvas.width = tileSizePx;
  canvas.height = tileSizePx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = false;
  const pxSize = tileSizePx / 16;

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = y * 16 + x;
      const token = data.pixels[i] ?? '0';
      const idx = token.charCodeAt(0) - 48;
      if (idx <= 0) continue; // transparent
      const color = data.palette[idx - 1];
      if (!color || color === 'transparent') continue;
      ctx.fillStyle = color;
      ctx.fillRect(Math.floor(x * pxSize), Math.floor(y * pxSize), Math.ceil(pxSize), Math.ceil(pxSize));
    }
  }

  tileImageCache.set(cacheKey, canvas);
  return canvas;
}

export const SkiaTileMapView = memo(function SkiaTileMapView(props: SkiaTileMapViewProps) {
  const { map, camera, viewTilesW, viewTilesH, tileSizePx, npcByPos, portalByPos, player } = props;

  const widthPx = viewTilesW * tileSizePx;
  const heightPx = viewTilesH * tileSizePx;

  const canvasRef = useRef<any>(null);
  const cacheRef = useRef<HTMLCanvasElement | null>(null);
  const dpr = useMemo(() => {
    // Pixel-art stability first: fractional DPR(1.25/1.5 등)에서 미세 seam/jitter가 발생하기 쉬워
    // 웹은 1x 백버퍼로 고정한다.
    return 1;
  }, []);

  useEffect(() => {
    let cache = cacheRef.current;
    if (!cache && typeof document !== 'undefined') {
      cache = document.createElement('canvas');
      cacheRef.current = cache;
    }
    if (!cache) return;

    const cacheCtx = cache.getContext('2d');
    if (!cacheCtx) return;

    const mapW = map.width * tileSizePx;
    const mapH = map.height * tileSizePx;
    if (cache.width !== mapW) cache.width = mapW;
    if (cache.height !== mapH) cache.height = mapH;

    cacheCtx.imageSmoothingEnabled = false;
    cacheCtx.clearRect(0, 0, mapW, mapH);

    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const idx = y * map.width + x;
        const tileId = map.tiles[idx] ?? 0;
        
        // 먼저 배경색 채우기 (오브젝트 타일은 잔디 배경)
        cacheCtx.fillStyle = tileBaseFill(tileId, false);
        cacheCtx.fillRect(x * tileSizePx, y * tileSizePx, tileSizePx, tileSizePx);
        
        // 픽셀 아트가 있으면 위에 그리기
        const tileImg = getTileImage(tileId, tileSizePx);
        if (tileImg) {
          cacheCtx.drawImage(tileImg, x * tileSizePx, y * tileSizePx);
        }
      }
    }
  }, [map.height, map.tiles, map.width, tileSizePx]);

  useEffect(() => {
    const canvas: any = canvasRef.current;
    if (!canvas) return;

    const ctx: CanvasRenderingContext2D | null = canvas.getContext?.('2d') ?? null;
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;

    // HiDPI backing store
    const backingW = Math.floor(widthPx * dpr);
    const backingH = Math.floor(heightPx * dpr);
    if (canvas.width !== backingW) canvas.width = backingW;
    if (canvas.height !== backingH) canvas.height = backingH;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, widthPx, heightPx);

    const cache = cacheRef.current;
    if (!cache) return;

    // ★ 핵심 수정: 캔버스 자체 스크롤 제거!
    // 부모 Animated.View의 transform이 이미 -renderInsetX/Y로 스크롤을 처리하므로,
    // 캔버스는 camera 위치의 타일들을 (0,0)부터 그대로 그립니다.
    // 이전에는 srcX/srcY로 캐시에서 잘라 그렸는데, 이것이 부모 transform과
    // 이중 스크롤을 일으켜 타일이 캐릭터와 함께 움직이는 버그를 유발했습니다.
    //
    // 방법: camera 기준으로 viewTilesW x viewTilesH 영역의 타일을
    // 캔버스 좌표 (0,0)부터 직접 배치합니다.
    for (let vy = 0; vy < viewTilesH; vy++) {
      for (let vx = 0; vx < viewTilesW; vx++) {
        const mx = camera.x + vx;
        const my = camera.y + vy;
        if (mx < 0 || my < 0 || mx >= map.width || my >= map.height) {
          // 맵 밖: 어두운 색으로 채우기
          ctx.fillStyle = '#1a1a2e';
          ctx.fillRect(vx * tileSizePx, vy * tileSizePx, tileSizePx, tileSizePx);
          continue;
        }
        // 캐시 캔버스에서 해당 타일 영역을 복사
        ctx.drawImage(
          cache,
          mx * tileSizePx, my * tileSizePx, tileSizePx, tileSizePx,
          vx * tileSizePx, vy * tileSizePx, tileSizePx, tileSizePx
        );
      }
    }

    // NPC/포탈/플레이어 스프라이트는 React 오버레이로 렌더링하므로
    // 캔버스에서는 타일맵만 그립니다 (이중 렌더링 방지).
  }, [camera.x, camera.y, dpr, heightPx, map.height, map.width, tileSizePx, viewTilesH, viewTilesW, widthPx]);

  return (
    <View style={{ width: widthPx, height: heightPx, overflow: 'hidden' }} pointerEvents="none">
      {React.createElement('canvas' as any, {
        ref: canvasRef,
        style: {
          width: widthPx,
          height: heightPx,
          imageRendering: 'pixelated',
          transform: 'translateZ(0)',
          display: 'block',
        },
      })}
    </View>
  );
});
