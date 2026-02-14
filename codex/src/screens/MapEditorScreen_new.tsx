import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import {
  Animated,
  Pressable,
  PanResponder,
  type GestureResponderEvent,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Dimensions,
  ActivityIndicator,
  Platform,
} from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { generateNpcIdentity } from '../services/openai/chatgpt';
import { createDefaultBundle } from '../data/defaultContent';
import type { EncounterDialog, UgcBundle } from '../types/ugc';
import { ScreenTransition } from '../navigation/ScreenTransition';
import { TileView } from '../components/TileView';

type Props = NativeStackScreenProps<RootStackParamList, 'MapEditor'>;

// ===== PIXEL RULE =====
const TILE = 16;
const MAP_SCALE = 2; // match in-game scale
const PALETTE_SCALE = 2; // keep palette tiles larger
const TILE_PX = TILE * MAP_SCALE;
const MAP_PADDING = 12;
const MAP_BORDER = 2;
const DRAG_GHOST_SIZE = 18;
// Debug overlay text can cause frequent re-renders during dragging/zooming.
// Keep it off by default to reduce jank; enable only when actively debugging.
const SHOW_DEBUG_TEXT = false;
const DEBUG_TEXT_HEIGHT = SHOW_DEBUG_TEXT ? 18 : 0;
const DEFAULT_FRAME_MAP_W = 16;
const DEFAULT_FRAME_MAP_H = 12;
const DEFAULT_FRAME_RAW_W = DEFAULT_FRAME_MAP_W * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;
const DEFAULT_FRAME_RAW_H = DEFAULT_FRAME_MAP_H * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;

type Category = {
  id: string;
  name: string;
  icon: string;
};

type TileItem = {
  id: number;
  name: string;
  category: string;
  icon?: string; // NPC와 포탈용 아이콘
};

// 프로필1: 기본 타일들
const CATEGORIES_PROFILE1: Category[] = [
  { id: 'village', name: '마을', icon: '🏘️' },
  { id: 'nature', name: '자연', icon: '🌲' },
  { id: 'building', name: '건물', icon: '🏢' },
  { id: 'floor', name: '바닥', icon: '⬜' },
  { id: 'special', name: '특수', icon: '⭐' },
];

// 프로필2: NPC와 포탈
const CATEGORIES_PROFILE2: Category[] = [
  { id: 'npc', name: 'NPC', icon: '👤' },
  { id: 'portal', name: '포탈', icon: '🌀' },
];

// 프로필3: 예비 (추후 확장)
const CATEGORIES_PROFILE3: Category[] = [
  { id: 'special', name: '특수', icon: '⭐' },
];

// Map editor palette items (keep this list small; map rendering supports any tileId via tilePixelData).
const PALETTE_ITEMS: TileItem[] = [
  // Profile 1
  { id: 3, name: '잔디', category: 'nature' },
  { id: 90, name: '흙길', category: 'nature' },
  { id: 93, name: '흙', category: 'nature' },
  { id: 91, name: '돌바닥', category: 'nature' },
  { id: 92, name: '의자', category: 'building' },
  { id: -1, name: '방호벽', category: 'special', icon: '✖' },

  // NPC (Profile 2)
  { id: 100, name: '점원', category: 'npc', icon: '🧑‍💼' },
  { id: 101, name: '경비', category: 'npc', icon: '💂' },
  { id: 102, name: '친구', category: 'npc', icon: '👨' },
  { id: 103, name: '선생님', category: 'npc', icon: '👨‍🏫' },
  { id: 104, name: '학생', category: 'npc', icon: '🧑‍🎓' },
  { id: 105, name: '상인', category: 'npc', icon: '👨‍💻' },

  // Portals (Profile 2)
  { id: 200, name: '소용돌이', category: 'portal', icon: '🌀' },
  { id: 201, name: '문', category: 'portal', icon: '🚪' },
  { id: 202, name: '상점문', category: 'portal', icon: '🏪' },
  { id: 203, name: '계단', category: 'portal', icon: '🪜' },
  { id: 204, name: '텔레포트', category: 'portal', icon: '✨' },
];

function paletteItemById(id: number): TileItem | null {
  return PALETTE_ITEMS.find((t) => t.id === id) ?? null;
}

function tileFallbackColor(tileId: number): string {
  if (tileId === 1) return '#162345'; // wall
  if (tileId === 2) return '#0E3A66'; // water
  if (tileId === 3 || tileId === 4 || tileId === 5 || tileId === 6) return '#81B639'; // grass
  if (tileId === 90 || tileId === 93) return '#A5814A'; // dirt
  if (tileId === 91) return '#6B7280'; // stone
  if (tileId === 92) return '#0B1A33'; // chair base (floor)
  return '#0B1A33'; // floor
}

function palettePreviewColor(item: TileItem): string {
  if (item.category === 'portal') return '#4C1D95';
  if (item.category === 'npc') return '#2D3748';
  if (item.category === 'special') return '#101A35';
  return tileFallbackColor(item.id);
}

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const TILE_SIZE = TILE * PALETTE_SCALE * 2;

export function MapEditorScreen({ navigation, route }: Props) {
  const { bundle, updateMap, upsertPortal, removePortal, upsertNpc, removeNpc, saveBundle, isLoading } = useUgcLibrary();
  const [selectedProfile, setSelectedProfile] = useState<number>(1);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [isTransitionVisible, setIsTransitionVisible] = useState(false);
  const [userZoom, setUserZoom] = useState(1);
  const [isResizing, setIsResizing] = useState(false);
  const [playerShift, setPlayerShift] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const dragRef = useRef<
    | { kind: 'NPC'; id: string; startX: number; startY: number; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | { kind: 'PORTAL'; id: string; startX: number; startY: number; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | { kind: 'PLAYER'; startX: number; startY: number; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | { kind: 'TILE'; startX: number; startY: number; tileId: number; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | { kind: 'BLOCKER'; startX: number; startY: number; blocker: boolean; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | { kind: 'TILE_BLOCKER'; startX: number; startY: number; tileId: number; blocker: boolean; startPageX?: number; startPageY?: number; startLocalX?: number; startLocalY?: number }
    | null
  >(null);
  // Drag hover is kept out of React state to avoid rerendering the entire tile grid on every pointer move.
  const dragHoverRef = useRef<{ x: number; y: number } | null>(null);
  const dragHoverPx = useRef(new Animated.ValueXY({ x: -9999, y: -9999 })).current;
  // Separate “ghost” position used as a drag marker.
  const dragGhostPx = useRef(new Animated.ValueXY({ x: -9999, y: -9999 })).current;
  const diagonalStepAxisRef = useRef<'x' | 'y'>('x');
  const dragDesiredRef = useRef<{ x: number; y: number } | null>(null);
  const dragStepRafRef = useRef<number | null>(null);
  const mapSizeRef = useRef<{ w: number; h: number }>({ w: 10, h: 10 });
  const dragHoverRafRef = useRef<number | null>(null);
  const pendingDragHoverRef = useRef<{ x: number; y: number } | null>(null);
  const pendingDragGhostRef = useRef<{ x: number; y: number } | null>(null);
  const lastSnapshotRef = useRef<{ bundle: UgcBundle; playerShift: { x: number; y: number }; userZoom: number } | null>(null);
  const lastFitZoomRef = useRef<number | null>(null);
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const panValueRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panRafRef = useRef<number | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number } | null>(null);

  const [renderWindow, setRenderWindow] = useState<{ x0: number; x1: number; y0: number; y1: number } | null>(null);
  const renderWindowRef = useRef<{ x0: number; x1: number; y0: number; y1: number } | null>(null);
  const renderWindowRafRef = useRef<number | null>(null);

  useEffect(() => {
    // 화면 진입 시 애니메이션 시작
    setIsTransitionVisible(true);
  }, []);

  useEffect(() => {
    isDraggingRef.current = isDragging;
    if (!isDragging) {
      dragRef.current = null;
      dragHoverRef.current = null;
      dragDesiredRef.current = null;
      if (dragStepRafRef.current != null) {
        cancelAnimationFrame(dragStepRafRef.current);
        dragStepRafRef.current = null;
      }
      dragHoverPx.setValue({ x: -9999, y: -9999 });
      dragGhostPx.setValue({ x: -9999, y: -9999 });
    }
  }, [dragGhostPx, dragHoverPx, isDragging]);

  // Cleanup hover RAF on unmount
  useEffect(() => {
    return () => {
      if (dragHoverRafRef.current != null) {
        cancelAnimationFrame(dragHoverRafRef.current);
        dragHoverRafRef.current = null;
      }
      if (dragStepRafRef.current != null) {
        cancelAnimationFrame(dragStepRafRef.current);
        dragStepRafRef.current = null;
      }
      pendingDragHoverRef.current = null;
    };
  }, []);

  const tickDragStep = useCallback(() => {
    dragStepRafRef.current = null;
    if (!isDraggingRef.current) return;
    const drag = dragRef.current;
    const desired = dragDesiredRef.current;
    if (!drag || !desired) return;

    const { w: mapW, h: mapH } = mapSizeRef.current;

    const cur = dragHoverRef.current ?? { x: drag.startX, y: drag.startY };
    const diffX = desired.x - cur.x;
    const diffY = desired.y - cur.y;
    if (diffX === 0 && diffY === 0) return;

    // Move ONLY one tile per tick. If diagonal, alternate axis.
    let axis: 'x' | 'y' = diffX !== 0 ? 'x' : 'y';
    if (diffX !== 0 && diffY !== 0) {
      axis = diagonalStepAxisRef.current;
      diagonalStepAxisRef.current = axis === 'x' ? 'y' : 'x';
    }

    let nextX = cur.x;
    let nextY = cur.y;
    if (axis === 'x' && diffX !== 0) nextX = cur.x + Math.sign(diffX);
    else if (axis === 'y' && diffY !== 0) nextY = cur.y + Math.sign(diffY);
    else if (diffX !== 0) nextX = cur.x + Math.sign(diffX);
    else nextY = cur.y + Math.sign(diffY);

    nextX = Math.max(0, Math.min(mapW - 1, nextX));
    nextY = Math.max(0, Math.min(mapH - 1, nextY));

    // Commit immediately (no React setState)
    dragHoverRef.current = { x: nextX, y: nextY };
    dragHoverPx.setValue({ x: MAP_PADDING + nextX * TILE_PX, y: MAP_PADDING + nextY * TILE_PX });
    dragGhostPx.setValue({
      x: MAP_PADDING + nextX * TILE_PX + (TILE_PX - DRAG_GHOST_SIZE) / 2,
      y: MAP_PADDING + nextY * TILE_PX + (TILE_PX - DRAG_GHOST_SIZE) / 2,
    });

    // Keep stepping until we reach desired (even if pointer stops moving)
    dragStepRafRef.current = requestAnimationFrame(tickDragStep);
  }, [dragGhostPx, dragHoverPx]);

  // 프로필에 따라 타일 목록 변경
  const currentTiles =
    selectedProfile === 1
      ? PALETTE_ITEMS.filter((t) => t.id === 3 || t.id === 90 || t.id === 93 || t.id === 91 || t.id === 92 || t.id === -1) // 프로필 1: 원래 타일 + 방호벽
      : selectedProfile === 2
      ? PALETTE_ITEMS.filter((t) => t.id >= 100) // NPC + 포탈 (100~)
      : [];

  const sceneIdParam = route.params?.sceneId;
  const currentScene = useMemo(() => {
    const scenes = bundle?.scenes ?? [];
    if (!scenes.length) return null;
    if (sceneIdParam) return scenes.find((s) => s.id === sceneIdParam) ?? scenes[0] ?? null;
    return scenes[0] ?? null;
  }, [bundle?.scenes, sceneIdParam]);

  const currentMap = useMemo(() => {
    const maps = bundle?.maps ?? [];
    if (!maps.length) return null;
    const mapId = currentScene?.mapId;
    if (!mapId) return null;
    return maps.find((m) => m.id === mapId) ?? null;
  }, [bundle?.maps, currentScene?.mapId]);
  const mapWidth = currentMap?.width ?? 10;
  const mapHeight = currentMap?.height ?? 10;
  mapSizeRef.current = { w: mapWidth, h: mapHeight };
  const mapTiles = currentMap?.tiles ?? [];
  const mapBlockers = currentMap?.blockers ?? [];
  const rawMapWidthPx = mapWidth * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;
  const rawMapHeightPx = mapHeight * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;
  const minMapSize = 6;
  const maxMapSize = 120;

  // Always freeze the visible map frame to the DEFAULT (10x10) map size.
  // (Important: avoid initial render "falling back" to rawMap size, which can make the
  // frame grow/shrink when resizing the map.)
  const frameW = Math.min(DEFAULT_FRAME_RAW_W, SCREEN_WIDTH - 24);
  const frameH = Math.min(DEFAULT_FRAME_RAW_H + 8 + DEBUG_TEXT_HEIGHT + 12, SCREEN_HEIGHT - 220);
  const availableW = frameW - 8;
  const availableH = frameH - (DEBUG_TEXT_HEIGHT + 20);
  const fitZoom = Math.min(availableW / rawMapWidthPx, availableH / rawMapHeightPx, 1);
  // Auto-shrink only when the fit zoom gets smaller (map grows / frame shrinks).
  // After that, allow the user to zoom in with the wheel even if it overflows the frame.
  useEffect(() => {
    const last = lastFitZoomRef.current;
    lastFitZoomRef.current = fitZoom;

    // First compute: if we loaded a big map, ensure we're not already beyond fit.
    if (last === null) {
      setUserZoom((prev) => (prev > fitZoom ? fitZoom : prev));
      return;
    }

    const EPS = 1e-3;

    // Only shrink when fitZoom decreased.
    if (fitZoom < last - EPS) {
      setUserZoom((prev) => (prev > fitZoom ? fitZoom : prev));
      return;
    }

    // If fitZoom increased (map got smaller) AND the user didn't manually adjust zoom
    // (meaning: current zoom == previous fitZoom), then grow zoom back to fit.
    if (fitZoom > last + EPS) {
      setUserZoom((prev) => (Math.abs(prev - last) < EPS ? fitZoom : prev));
    }
  }, [fitZoom]);

  const zoom = Math.max(0.4, Math.min(userZoom, 2.5));

  const computeRenderWindow = useCallback(
    (panX: number, panY: number) => {
      // Compute the visible rect in map-local coordinates.
      // Note: panX/panY are in screen pixels; scale is applied first, then translate.
      const scaledW = rawMapWidthPx * zoom;
      const scaledH = rawMapHeightPx * zoom;
      const left = (availableW - scaledW) / 2 + panX;
      const top = (availableH - scaledH) / 2 + panY;

      const visL = (0 - left) / Math.max(0.01, zoom);
      const visT = (0 - top) / Math.max(0.01, zoom);
      const visR = (availableW - left) / Math.max(0.01, zoom);
      const visB = (availableH - top) / Math.max(0.01, zoom);

      const margin = 2;
      const x0 = Math.max(0, Math.floor((visL - MAP_PADDING) / TILE_PX) - margin);
      const y0 = Math.max(0, Math.floor((visT - MAP_PADDING) / TILE_PX) - margin);
      const x1 = Math.min(mapWidth - 1, Math.ceil((visR - MAP_PADDING) / TILE_PX) + margin);
      const y1 = Math.min(mapHeight - 1, Math.ceil((visB - MAP_PADDING) / TILE_PX) + margin);
      return { x0, x1, y0, y1 };
    },
    [availableH, availableW, mapHeight, mapWidth, rawMapHeightPx, rawMapWidthPx, zoom]
  );

  // Map grid overlay line width (keeps lines visible even when zoom < 1).
  const gridLineWidth = useMemo(() => {
    const inv = 1 / Math.max(0.01, zoom);
    return Math.max(0.5, Math.min(2, inv));
  }, [zoom]);

  const clampPan = useCallback(
    (p: { x: number; y: number }) => {
      const scaledW = rawMapWidthPx * zoom;
      const scaledH = rawMapHeightPx * zoom;

      // We center the map in the viewport; allow panning only when the content is larger.
      const maxX = Math.max(0, (scaledW - availableW) / 2);
      const maxY = Math.max(0, (scaledH - availableH) / 2);

      const clampedX = Math.max(-maxX, Math.min(maxX, p.x));
      const clampedY = Math.max(-maxY, Math.min(maxY, p.y));
      return { x: clampedX, y: clampedY, maxX, maxY };
    },
    [availableH, availableW, rawMapHeightPx, rawMapWidthPx, zoom]
  );

  // Track live pan values without rerenders, but update the rendered tile window at most once per frame.
  useEffect(() => {
    const id = pan.addListener((v) => {
      panValueRef.current = { x: v.x, y: v.y };
      if (isDraggingRef.current) return;
      if (renderWindowRafRef.current != null) return;

      renderWindowRafRef.current = requestAnimationFrame(() => {
        renderWindowRafRef.current = null;
        const cur = panValueRef.current;
        const next = computeRenderWindow(cur.x, cur.y);
        const prev = renderWindowRef.current;
        if (!prev || prev.x0 !== next.x0 || prev.x1 !== next.x1 || prev.y0 !== next.y0 || prev.y1 !== next.y1) {
          renderWindowRef.current = next;
          setRenderWindow(next);
        }
      });
    });
    return () => {
      pan.removeListener(id);
      if (renderWindowRafRef.current != null) {
        cancelAnimationFrame(renderWindowRafRef.current);
        renderWindowRafRef.current = null;
      }
    };
  }, [computeRenderWindow, pan]);

  // Whenever zoom/map/frame changes, keep the current pan within bounds.
  useEffect(() => {
    const cur = panValueRef.current;
    const next = clampPan(cur);
    if (Math.abs(next.x - cur.x) > 0.5 || Math.abs(next.y - cur.y) > 0.5) {
      pan.setValue({ x: next.x, y: next.y });
    }
  }, [clampPan, pan]);

  // Recompute render window on zoom/map resize changes.
  useEffect(() => {
    const cur = panValueRef.current;
    const next = computeRenderWindow(cur.x, cur.y);
    renderWindowRef.current = next;
    setRenderWindow(next);
  }, [computeRenderWindow, mapHeight, mapWidth, zoom]);

  const canPan = useMemo(() => {
    const { maxX, maxY } = clampPan(panValueRef.current);
    return maxX > 0.5 || maxY > 0.5;
  }, [clampPan]);

  const updateDragHoverByDelta = useCallback(
    (dx: number, dy: number) => {
      if (!isDraggingRef.current) return;
      const drag = dragRef.current;
      if (!drag) return;
      // Convert screen delta (dx/dy) into map-content pixels by removing zoom.
      const invZoom = 1 / Math.max(0.01, zoom);

      // Desired tile under the pointer.
      // Use rounding so it responds earlier than strict tile-boundary crossing.
      const dxTiles = Math.round((dx * invZoom) / TILE_PX);
      const dyTiles = Math.round((dy * invZoom) / TILE_PX);
      const desiredX = Math.max(0, Math.min(mapWidth - 1, drag.startX + dxTiles));
      const desiredY = Math.max(0, Math.min(mapHeight - 1, drag.startY + dyTiles));
      dragDesiredRef.current = { x: desiredX, y: desiredY };

      // Ensure step loop is running.
      if (dragStepRafRef.current == null) {
        dragStepRafRef.current = requestAnimationFrame(tickDragStep);
      }
    },
    [mapHeight, mapWidth, tickDragStep, zoom]
  );

  const finishDrag = useCallback(() => {
    if (!isDraggingRef.current) return;

    // end drag mode first (avoid stray onPress)
    isDraggingRef.current = false;
    setIsDragging(false);

    const drag = dragRef.current;
    const hover = dragHoverRef.current;
    if (!drag || !hover || !bundle || !currentScene) return;

    const { x: toX, y: toY } = hover;
    if (toX === drag.startX && toY === drag.startY) return;

    const occupiedNpc = (bundle.npcs ?? []).find((n) => n.sceneId === currentScene.id && n.x === toX && n.y === toY);
    const occupiedPortal = (bundle.portals ?? []).find(
      (p) => p.fromSceneId === currentScene.id && p.fromX === toX && p.fromY === toY
    );

    if (drag.kind === 'PLAYER') {
      // Player marker in the editor: move by updating the local shift.
      const base = { x: 5, y: 9 };
      setPlayerShift({ x: toX - base.x, y: toY - base.y });
      return;
    }

    if (drag.kind === 'NPC') {
      if (occupiedNpc && occupiedNpc.id !== drag.id) return;
      if (occupiedPortal) return;
      const npc = (bundle.npcs ?? []).find((n) => n.id === drag.id);
      if (!npc) return;
      void upsertNpc({ ...npc, x: toX, y: toY });
      return;
    }

    if (drag.kind === 'PORTAL') {
      if (occupiedPortal && occupiedPortal.id !== drag.id) return;
      if (occupiedNpc) return;
      const portal = (bundle.portals ?? []).find((p) => p.id === drag.id);
      if (!portal) return;
      const shouldMoveSelfTarget =
        portal.toSceneId === portal.fromSceneId && portal.toX === portal.fromX && portal.toY === portal.fromY;
      const nextPortal = {
        ...portal,
        fromX: toX,
        fromY: toY,
        ...(shouldMoveSelfTarget ? { toX, toY } : {}),
      };
      void upsertPortal(nextPortal as any);
      return;
    }

    // TILE / BLOCKER (and both): swap between source and destination.
    if (!currentMap) return;
    const size = mapWidth * mapHeight;
    const safeTiles = Array.from({ length: size }, (_, i) => mapTiles[i] ?? 0);
    const safeBlockers = Array.from({ length: size }, (_, i) => !!mapBlockers[i]);

    const fromIndex = drag.startY * mapWidth + drag.startX;
    const toIndex = toY * mapWidth + toX;
    if (fromIndex < 0 || fromIndex >= size || toIndex < 0 || toIndex >= size) return;

    const nextTiles = [...safeTiles];
    const nextBlockers = [...safeBlockers];

    if (drag.kind === 'TILE') {
      const fromTile = drag.tileId;
      const toTile = nextTiles[toIndex] ?? 0;
      nextTiles[toIndex] = fromTile;
      nextTiles[fromIndex] = toTile;
      void updateMap({ ...currentMap, tiles: nextTiles, blockers: nextBlockers });
      return;
    }

    if (drag.kind === 'BLOCKER') {
      const fromB = !!drag.blocker;
      const toB = !!nextBlockers[toIndex];
      nextBlockers[toIndex] = fromB;
      nextBlockers[fromIndex] = toB;
      void updateMap({ ...currentMap, tiles: nextTiles, blockers: nextBlockers });
      return;
    }

    if (drag.kind === 'TILE_BLOCKER') {
      const fromTile = drag.tileId;
      const fromB = !!drag.blocker;
      const toTile = nextTiles[toIndex] ?? 0;
      const toB = !!nextBlockers[toIndex];
      nextTiles[toIndex] = fromTile;
      nextTiles[fromIndex] = toTile;
      nextBlockers[toIndex] = fromB;
      nextBlockers[fromIndex] = toB;
      void updateMap({ ...currentMap, tiles: nextTiles, blockers: nextBlockers });
      return;
    }
  }, [bundle, currentMap, currentScene, mapBlockers, mapHeight, mapTiles, mapWidth, setPlayerShift, updateMap, upsertNpc, upsertPortal]);

  const panResponder = useMemo(() => {
    const threshold = 3;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_evt, gesture) => {
        // If we're in drag mode, always capture movement for drag.
        if (isDraggingRef.current || !!dragRef.current) {
          return Math.abs(gesture.dx) > threshold || Math.abs(gesture.dy) > threshold;
        }
        if (!canPan) return false;
        return Math.abs(gesture.dx) > threshold || Math.abs(gesture.dy) > threshold;
      },
      onMoveShouldSetPanResponder: (_evt, gesture) => {
        if (isDraggingRef.current || !!dragRef.current) {
          return Math.abs(gesture.dx) > threshold || Math.abs(gesture.dy) > threshold;
        }
        if (!canPan) return false;
        return Math.abs(gesture.dx) > threshold || Math.abs(gesture.dy) > threshold;
      },
      onPanResponderGrant: () => {
        if (isDraggingRef.current || !!dragRef.current) return;
        panStartRef.current = panValueRef.current;
        setIsPanning(true);
      },
      onPanResponderMove: (evt, gesture) => {
        // If a drag target exists, never pan the map.
        if (isDraggingRef.current || !!dragRef.current) {
          updateDragHoverByDelta(gesture.dx, gesture.dy);
          return;
        }

        const next = clampPan({
          x: panStartRef.current.x + gesture.dx,
          y: panStartRef.current.y + gesture.dy,
        });
        // Throttle to one update per animation frame.
        pendingPanRef.current = { x: next.x, y: next.y };
        if (panRafRef.current != null) return;
        panRafRef.current = requestAnimationFrame(() => {
          panRafRef.current = null;
          const v = pendingPanRef.current;
          if (v) pan.setValue(v);
        });
      },
      onPanResponderRelease: () => {
        if (isDraggingRef.current || !!dragRef.current) {
          finishDrag();
          return;
        }

        const next = clampPan(panValueRef.current);
        pan.setValue({ x: next.x, y: next.y });
        setIsPanning(false);
      },
      onPanResponderTerminationRequest: () => true,
      onPanResponderTerminate: () => {
        if (isDraggingRef.current || !!dragRef.current) {
          finishDrag();
          return;
        }

        const next = clampPan(panValueRef.current);
        pan.setValue({ x: next.x, y: next.y });
        setIsPanning(false);
      },
    });
  }, [canPan, clampPan, finishDrag, pan, updateDragHoverByDelta]);
  
  const portals = bundle?.portals?.filter(p => p.fromSceneId === currentScene?.id) ?? [];
  const npcs = bundle?.npcs?.filter(n => n.sceneId === currentScene?.id) ?? [];

  const portalByPos = useMemo(() => {
    const m = new Map<string, (typeof portals)[number]>();
    for (const p of portals) m.set(`${p.fromX},${p.fromY}`, p);
    return m;
  }, [portals]);

  const npcByPos = useMemo(() => {
    const m = new Map<string, (typeof npcs)[number]>();
    for (const n of npcs) m.set(`${n.x},${n.y}`, n);
    return m;
  }, [npcs]);
  const playerPosBase = { x: 5, y: 9 };
  const playerPos = { x: playerPosBase.x + playerShift.x, y: playerPosBase.y + playerShift.y };

  const startDragAt = useCallback(
    (x: number, y: number, evt?: GestureResponderEvent) => {
      if (!bundle || !currentScene) return;

      const npc = (bundle.npcs ?? []).find((n) => n.sceneId === currentScene.id && n.x === x && n.y === y) ?? null;
      const portal =
        (bundle.portals ?? []).find((p) => p.fromSceneId === currentScene.id && p.fromX === x && p.fromY === y) ?? null;

      const index = y * mapWidth + x;
      const tileId = mapTiles[index] ?? 0;
      const blocker = !!mapBlockers[index];
      const isPlayerHere = playerPos.x === x && playerPos.y === y;

      // If nothing exists on this cell, don't enter drag mode.
      if (!isPlayerHere && !npc && !portal && tileId === 0 && !blocker) return;

      // Prefer dragging NPC if both exist (shouldn't happen, but just in case)
      const nativeEvt: any = evt?.nativeEvent;
      const startPageX: number | undefined =
        typeof nativeEvt?.pageX === 'number'
          ? nativeEvt.pageX
          : typeof nativeEvt?.clientX === 'number'
            ? nativeEvt.clientX
            : undefined;
      const startPageY: number | undefined =
        typeof nativeEvt?.pageY === 'number'
          ? nativeEvt.pageY
          : typeof nativeEvt?.clientY === 'number'
            ? nativeEvt.clientY
            : undefined;

      // Local coords within the pressed tile (helps ghost follow pointer inside the snapped tile).
      const startLocalX: number | undefined =
        typeof nativeEvt?.locationX === 'number'
          ? nativeEvt.locationX
          : typeof nativeEvt?.offsetX === 'number'
            ? nativeEvt.offsetX
            : undefined;
      const startLocalY: number | undefined =
        typeof nativeEvt?.locationY === 'number'
          ? nativeEvt.locationY
          : typeof nativeEvt?.offsetY === 'number'
            ? nativeEvt.offsetY
            : undefined;

      // Stop panning immediately if a drag begins.
      if (panRafRef.current != null) {
        cancelAnimationFrame(panRafRef.current);
        panRafRef.current = null;
      }
      pendingPanRef.current = null;
      setIsPanning(false);

      // Pick what to drag:
      // - Profile 2 (NPC/포탈): prefer NPC/PORTAL
      // - Others: prefer TILE/BLOCKER
      const preferEntities = selectedProfile === 2;

      // Player can always be dragged when pressed.
      if (isPlayerHere) {
        dragRef.current = { kind: 'PLAYER', startX: x, startY: y, startPageX, startPageY, startLocalX, startLocalY };
      } else if (preferEntities) {
        if (npc) {
          dragRef.current = { kind: 'NPC', id: npc.id, startX: x, startY: y, startPageX, startPageY, startLocalX, startLocalY };
        } else if (portal) {
          dragRef.current = { kind: 'PORTAL', id: portal.id, startX: x, startY: y, startPageX, startPageY, startLocalX, startLocalY };
        } else if (tileId !== 0 && blocker) {
          dragRef.current = { kind: 'TILE_BLOCKER', startX: x, startY: y, tileId, blocker, startPageX, startPageY, startLocalX, startLocalY };
        } else if (tileId !== 0) {
          dragRef.current = { kind: 'TILE', startX: x, startY: y, tileId, startPageX, startPageY, startLocalX, startLocalY };
        } else {
          dragRef.current = { kind: 'BLOCKER', startX: x, startY: y, blocker, startPageX, startPageY, startLocalX, startLocalY };
        }
      } else {
        if (tileId !== 0 && blocker) {
          dragRef.current = { kind: 'TILE_BLOCKER', startX: x, startY: y, tileId, blocker, startPageX, startPageY, startLocalX, startLocalY };
        } else if (tileId !== 0) {
          dragRef.current = { kind: 'TILE', startX: x, startY: y, tileId, startPageX, startPageY, startLocalX, startLocalY };
        } else if (blocker) {
          dragRef.current = { kind: 'BLOCKER', startX: x, startY: y, blocker, startPageX, startPageY, startLocalX, startLocalY };
        } else if (npc) {
          dragRef.current = { kind: 'NPC', id: npc.id, startX: x, startY: y, startPageX, startPageY, startLocalX, startLocalY };
        } else {
          dragRef.current = { kind: 'PORTAL', id: portal!.id, startX: x, startY: y, startPageX, startPageY, startLocalX, startLocalY };
        }
      }

      isDraggingRef.current = true;
      setIsDragging(true);
      dragHoverRef.current = { x, y };
      dragHoverPx.setValue({ x: MAP_PADDING + x * TILE_PX, y: MAP_PADDING + y * TILE_PX });
      dragGhostPx.setValue({
        x: MAP_PADDING + x * TILE_PX + (TILE_PX - DRAG_GHOST_SIZE) / 2,
        y: MAP_PADDING + y * TILE_PX + (TILE_PX - DRAG_GHOST_SIZE) / 2,
      });
    },
    [bundle, currentScene, dragGhostPx, dragHoverPx, mapBlockers, mapTiles, mapWidth, playerPos.x, playerPos.y, selectedProfile]
  );

  const webDragProps = useMemo(() => {
    if (Platform.OS !== 'web') return undefined;

    const getPoint = (e: any): { x: number; y: number } | null => {
      const ne = e?.nativeEvent ?? e;
      const touch = ne?.touches?.[0] ?? ne?.changedTouches?.[0];
      const x =
        (typeof touch?.pageX === 'number' ? touch.pageX : undefined) ??
        (typeof ne?.pageX === 'number' ? ne.pageX : undefined) ??
        (typeof touch?.clientX === 'number' ? touch.clientX : undefined) ??
        (typeof ne?.clientX === 'number' ? ne.clientX : undefined);
      const y =
        (typeof touch?.pageY === 'number' ? touch.pageY : undefined) ??
        (typeof ne?.pageY === 'number' ? ne.pageY : undefined) ??
        (typeof touch?.clientY === 'number' ? touch.clientY : undefined) ??
        (typeof ne?.clientY === 'number' ? ne.clientY : undefined);
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      return { x, y };
    };

    const onMove = (e: any) => {
      if (!isDraggingRef.current) return;
      const drag = dragRef.current;
      if (!drag || typeof drag.startPageX !== 'number' || typeof drag.startPageY !== 'number') return;
      const p = getPoint(e);
      if (!p) return;
      updateDragHoverByDelta(p.x - drag.startPageX, p.y - drag.startPageY);
    };

    const onEnd = (_e: any) => {
      if (!isDraggingRef.current) return;
      finishDrag();
    };

    return {
      onMouseMove: onMove,
      onMouseUp: onEnd,
      onMouseLeave: onEnd,
      onTouchMove: onMove,
      onTouchEnd: onEnd,
      onTouchCancel: onEnd,
    } as any;
  }, [finishDrag, updateDragHoverByDelta]);

  // Web: during dragging, child Pressables can swallow mouse/touch move events so that
  // the viewport View never receives onMouseMove/onTouchMove. Attach global listeners
  // while dragging to keep the drag hover following the pointer.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isDragging) return;

    const getPoint = (ev: any): { x: number; y: number } | null => {
      const e = ev?.nativeEvent ?? ev;
      const t = e?.touches?.[0] ?? e?.changedTouches?.[0];
      const x =
        (typeof t?.pageX === 'number' ? t.pageX : undefined) ??
        (typeof e?.pageX === 'number' ? e.pageX : undefined) ??
        (typeof t?.clientX === 'number' ? t.clientX : undefined) ??
        (typeof e?.clientX === 'number' ? e.clientX : undefined);
      const y =
        (typeof t?.pageY === 'number' ? t.pageY : undefined) ??
        (typeof e?.pageY === 'number' ? e.pageY : undefined) ??
        (typeof t?.clientY === 'number' ? t.clientY : undefined) ??
        (typeof e?.clientY === 'number' ? e.clientY : undefined);
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      return { x, y };
    };

    const onMove = (ev: any) => {
      if (!isDraggingRef.current) return;
      const drag = dragRef.current;
      if (!drag) return;

      // Initialize startPageX/Y if missing (some long-press events on web don't include them).
      if (typeof drag.startPageX !== 'number' || typeof drag.startPageY !== 'number') {
        const p0 = getPoint(ev);
        if (!p0) return;
        dragRef.current = { ...drag, startPageX: p0.x, startPageY: p0.y } as any;
        return;
      }

      const p = getPoint(ev);
      if (!p) return;
      updateDragHoverByDelta(p.x - drag.startPageX, p.y - drag.startPageY);
    };

    const onEnd = () => {
      if (!isDraggingRef.current) return;
      finishDrag();
    };

    // Attach at document level (capture phase) so events fire even when child nodes stop propagation.
    // Use passive:false so preventDefault works for touch scrolling.
    const moveOpts: any = { capture: true, passive: false };
    const endOpts: any = { capture: true };

    document.addEventListener('pointermove', onMove as any, moveOpts);
    document.addEventListener('pointerup', onEnd as any, endOpts);
    document.addEventListener('pointercancel', onEnd as any, endOpts);

    document.addEventListener('mousemove', onMove as any, moveOpts);
    document.addEventListener('mouseup', onEnd as any, endOpts);
    document.addEventListener('touchmove', onMove as any, moveOpts);
    document.addEventListener('touchend', onEnd as any, endOpts);
    document.addEventListener('touchcancel', onEnd as any, endOpts);
    window.addEventListener('blur', onEnd as any);

    return () => {
      document.removeEventListener('pointermove', onMove as any, moveOpts);
      document.removeEventListener('pointerup', onEnd as any, endOpts);
      document.removeEventListener('pointercancel', onEnd as any, endOpts);

      document.removeEventListener('mousemove', onMove as any, moveOpts);
      document.removeEventListener('mouseup', onEnd as any, endOpts);
      document.removeEventListener('touchmove', onMove as any, moveOpts);
      document.removeEventListener('touchend', onEnd as any, endOpts);
      document.removeEventListener('touchcancel', onEnd as any, endOpts);
      window.removeEventListener('blur', onEnd as any);
    };
  }, [finishDrag, isDragging, updateDragHoverByDelta]);

  // Cross-platform responder fallback: on some platforms/situations PanResponder may not
  // receive move events after a long-press (especially on web). These handlers keep dragging stable.
  const responderDragProps = useMemo(() => {
    const getPoint = (e: any): { x: number; y: number } | null => {
      const ne = e?.nativeEvent ?? e;
      const touch = ne?.touches?.[0] ?? ne?.changedTouches?.[0];
      const x =
        (typeof touch?.pageX === 'number' ? touch.pageX : undefined) ??
        (typeof ne?.pageX === 'number' ? ne.pageX : undefined) ??
        (typeof touch?.clientX === 'number' ? touch.clientX : undefined) ??
        (typeof ne?.clientX === 'number' ? ne.clientX : undefined);
      const y =
        (typeof touch?.pageY === 'number' ? touch.pageY : undefined) ??
        (typeof ne?.pageY === 'number' ? ne.pageY : undefined) ??
        (typeof touch?.clientY === 'number' ? touch.clientY : undefined) ??
        (typeof ne?.clientY === 'number' ? ne.clientY : undefined);
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      return { x, y };
    };

    const onMove = (e: any) => {
      if (!isDraggingRef.current) return;
      const drag = dragRef.current;
      if (!drag) return;

      // If we couldn't read startPageX/Y at long-press time, initialize on first move.
      if (typeof drag.startPageX !== 'number' || typeof drag.startPageY !== 'number') {
        const p0 = getPoint(e);
        if (!p0) return;
        dragRef.current = { ...drag, startPageX: p0.x, startPageY: p0.y } as any;
        return;
      }

      const p = getPoint(e);
      if (!p) return;
      updateDragHoverByDelta(p.x - drag.startPageX, p.y - drag.startPageY);
    };

    const onEnd = () => {
      if (!isDraggingRef.current) return;
      finishDrag();
    };

    return {
      onMoveShouldSetResponderCapture: () => isDraggingRef.current,
      onResponderMove: onMove,
      onResponderRelease: onEnd,
      onResponderTerminate: onEnd,
      onResponderTerminationRequest: () => true,
    } as any;
  }, [finishDrag, updateDragHoverByDelta]);

  if (isLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#4C6FFF" />
      </View>
    );
  }

  const handleTilePress = async (x: number, y: number) => {
    if (isDraggingRef.current) return;
    if (!currentMap || !currentScene || selectedTile === null) return;

    // 방호벽(충돌만) 토글
    if (selectedTile === -1) {
      const index = y * mapWidth + x;
      const next = Array.from({ length: mapWidth * mapHeight }, (_, i) => !!mapBlockers[i]);
      next[index] = !next[index];
      await updateMap({ ...currentMap, blockers: next });
      return;
    }
    
    // 포탈 타일 (200-204)
    if (selectedTile >= 200 && selectedTile < 300) {
      // 기존 포탈 제거
      const existingPortal = portals.find(p => p.fromX === x && p.fromY === y);
      if (existingPortal) {
        await removePortal(existingPortal.id);
        // If anything already exists here, treat this click as "erase" (do not place new).
        return;
      }
      
      // 새 포탈 생성
      const portalKind = 
        selectedTile === 200 ? 'VORTEX' :
        selectedTile === 201 ? 'DOOR' :
        selectedTile === 202 ? 'SHOP_DOOR' :
        selectedTile === 203 ? 'DOOR' : // 계단
        'VORTEX'; // 텔레포트
      
      const portalLabel = paletteItemById(selectedTile)?.name || '포탈';
      
      await upsertPortal({
        id: `portal_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        label: portalLabel,
        kind: portalKind as any,
        fromSceneId: currentScene.id,
        fromX: x,
        fromY: y,
        toSceneId: currentScene.id, // 기본값 (차원 화면에서 연결 설정)
        toX: x,
        toY: y,
      });
      return;
    }
    
    // NPC 타일 (100-199)
    if (selectedTile >= 100 && selectedTile < 200) {
      // 기존 NPC 제거
      const existingNpc = npcs.find(n => n.x === x && n.y === y);
      if (existingNpc) {
        await removeNpc(existingNpc.id);
        // If anything already exists here, treat this click as "erase" (do not place new).
        return;
      }
      
      // 새 NPC 생성
      const npcRole = 
        selectedTile === 100 ? 'CLERK' :
        selectedTile === 101 ? 'SECURITY' :
        selectedTile === 102 ? 'FRIEND' :
        selectedTile === 103 ? 'TUTOR' :
        'OTHER';
      
      const fallbackName = paletteItemById(selectedTile)?.name || 'NPC';
      const npcId = `npc_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const encounterId = `encounter_${npcId}`;

      let generatedName = fallbackName;
      let generatedPersona = 'A location-aware NPC.';
      let generatedOpening = 'Hi there.';

      try {
        const identity = await generateNpcIdentity({
          role: npcRole,
          sceneName: currentScene?.name,
          mapName: currentMap?.name,
          position: { x, y },
        });
        generatedName = identity.name || fallbackName;
        generatedPersona = identity.persona || generatedPersona;
        generatedOpening = identity.openingLine || generatedOpening;
      } catch (err) {
        console.warn('NPC identity generation failed, using fallback:', err);
      }

      const encounter: EncounterDialog = {
        id: encounterId,
        title: `${generatedName} Encounter`,
        language: 'en',
        topic: 'Free talk',
        openingLine: generatedOpening,
        npcName: generatedName,
        npcPersona: generatedPersona,
        visualProps: [],
      };

      const nextBundle = {
        ...bundle!,
        encounters: [...(bundle?.encounters ?? []), encounter],
      };
      await saveBundle(nextBundle);

      await upsertNpc({
        id: npcId,
        name: generatedName,
        role: npcRole as any,
        sceneId: currentScene.id,
        x,
        y,
        encounterId,
      });
      return;
    }
    
    // 일반 타일 배치
    const index = y * mapWidth + x;

    // Profile 1: tiles do NOT overlap. If something is already placed here, remove it instead of replacing.
    if (selectedProfile === 1) {
      const hasTile = (mapTiles[index] ?? 0) !== 0;
      if (hasTile) {
        const cleared = [...mapTiles];
        cleared[index] = 0;
        await updateMap({ ...currentMap, tiles: cleared });
        return;
      }
    }

    const newTiles = [...mapTiles];
    newTiles[index] = selectedTile;
    await updateMap({ ...currentMap, tiles: newTiles });
  };

  const resizeMap = async (nextWidth: number, nextHeight: number) => {
    if (!bundle || !currentMap) return;
    if (isResizing) return;
    setIsResizing(true);

    const clampedW = Math.max(minMapSize, Math.min(maxMapSize, nextWidth));
    const clampedH = Math.max(minMapSize, Math.min(maxMapSize, nextHeight));
    if (clampedW === mapWidth && clampedH === mapHeight) {
      setIsResizing(false);
      return;
    }

    // Symmetric resize: add/remove a 1-tile border on ALL sides.
    // That means width/height change by 2 per step and existing content shifts by (dx,dy).
    const dx = Math.floor((clampedW - mapWidth) / 2);
    const dy = Math.floor((clampedH - mapHeight) / 2);

    const nextTiles = Array.from({ length: clampedW * clampedH }, (_, i) => {
      const xNew = i % clampedW;
      const yNew = Math.floor(i / clampedW);

      const xOld = xNew - dx;
      const yOld = yNew - dy;

      if (xOld >= 0 && xOld < mapWidth && yOld >= 0 && yOld < mapHeight) {
        return mapTiles[yOld * mapWidth + xOld] ?? 0;
      }
      return 0;
    });

    const nextBlockers = Array.from({ length: clampedW * clampedH }, (_, i) => {
      const xNew = i % clampedW;
      const yNew = Math.floor(i / clampedW);

      const xOld = xNew - dx;
      const yOld = yNew - dy;

      if (xOld >= 0 && xOld < mapWidth && yOld >= 0 && yOld < mapHeight) {
        return !!mapBlockers[yOld * mapWidth + xOld];
      }
      return false;
    });

    // Auto-fit zoom so the larger map stays inside the fixed frame.
    const nextRawW = clampedW * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;
    const nextRawH = clampedH * TILE_PX + MAP_PADDING * 2 + MAP_BORDER * 2;
    const fit = Math.min(availableW / nextRawW, availableH / nextRawH, 1);
    // 프레임은 고정, 맵이 커지면 자동으로 줌을 낮춰서 안에 맞춤
    setUserZoom((prev) => Math.max(0.4, Math.min(prev, fit)));

    // Snapshot for undo (only keeps the most recent resize)
    lastSnapshotRef.current = { bundle, playerShift, userZoom };

    // Build next bundle atomically to avoid hook-closure overwrites (updateMap vs upsertPortal/Npc).
    const nextMap = { ...currentMap, width: clampedW, height: clampedH, tiles: nextTiles, blockers: nextBlockers };

    const nextPortalsAll = (bundle.portals ?? []).map((p) => {
      if (!currentScene || p.fromSceneId !== currentScene.id) return p;
      const nextFromX = p.fromX + dx;
      const nextFromY = p.fromY + dy;
      if (nextFromX < 0 || nextFromX >= clampedW || nextFromY < 0 || nextFromY >= clampedH) return null;
      const nextTo =
        p.toSceneId === currentScene.id
          ? { toX: p.toX + dx, toY: p.toY + dy }
          : { toX: p.toX, toY: p.toY };
      return { ...p, fromX: nextFromX, fromY: nextFromY, ...nextTo };
    }).filter(Boolean) as any[];

    // Dedupe: one portal per tile per scene (match useUgcLibrary rule)
    const portalByTile = new Map<string, any>();
    for (const p of nextPortalsAll) {
      const k = `${p.fromSceneId}:${p.fromX}:${p.fromY}`;
      if (!portalByTile.has(k)) portalByTile.set(k, p);
      else {
        // Prefer keeping earlier portal; ignore duplicates
      }
    }
    const nextPortals = Array.from(portalByTile.values());

    const nextNpcsAll = (bundle.npcs ?? []).map((n) => {
      if (!currentScene || n.sceneId !== currentScene.id) return n;
      const nextX = n.x + dx;
      const nextY = n.y + dy;
      if (nextX < 0 || nextX >= clampedW || nextY < 0 || nextY >= clampedH) return null;
      return { ...n, x: nextX, y: nextY };
    }).filter(Boolean) as any[];

    const nextBundle = {
      ...bundle,
      maps: bundle.maps.map((m) => (m.id === nextMap.id ? nextMap : m)),
      portals: nextPortals,
      npcs: nextNpcsAll,
    };

    await saveBundle(nextBundle);

    // Keep the player marker attached to the same tiles under the same symmetric shift.
    setPlayerShift((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    setIsResizing(false);
  };

  const restoreDefaultPortals = async () => {
    if (!bundle) return;
    const defaults = createDefaultBundle().portals ?? [];
    if (defaults.length === 0) return;

    const existing = bundle.portals ?? [];
    const existingIds = new Set(existing.map((p) => p.id));
    const merged = [...existing];
    for (const p of defaults) {
      if (!existingIds.has(p.id)) merged.push(p);
    }
    await saveBundle({ ...bundle, portals: merged });
  };

  const undoLastResize = async () => {
    const snap = lastSnapshotRef.current;
    if (!snap) return;
    await saveBundle(snap.bundle);
    setPlayerShift(snap.playerShift);
    setUserZoom(snap.userZoom);
    lastSnapshotRef.current = null;
  };

  const handleWheel = (e: any) => {
    if (Platform.OS !== 'web') return;
    const deltaY = e?.nativeEvent?.deltaY ?? e?.deltaY ?? 0;
    const step = 0.08;
    const minZoom = 0.4;
    const maxZoom = 2.5;
    // 휠 내림(아래로) = 확대, 휠 올림(위로) = 축소
    const next = deltaY > 0 ? userZoom + step : userZoom - step;
    setUserZoom(Math.max(minZoom, Math.min(maxZoom, next)));
  };

  const webWheelProps = Platform.OS === 'web' ? ({ onWheel: handleWheel } as any) : undefined;

  // Center-fixed zoom (avoid "drifting" caused by layout containers).
  const mapTransformStyle = useMemo(
    () => ({ transform: [{ scale: zoom }, { translateX: pan.x }, { translateY: pan.y }] }),
    [pan.x, pan.y, zoom]
  );

  const mapContentW = mapWidth * TILE_PX;
  const mapContentH = mapHeight * TILE_PX;

  const gridOverlay = useMemo(() => {
    // Render lines only between tiles (not on the outer border).
    const vLines = Array.from({ length: Math.max(0, mapWidth - 1) }, (_, i) => i + 1);
    const hLines = Array.from({ length: Math.max(0, mapHeight - 1) }, (_, i) => i + 1);
    return (
      <View
        pointerEvents="none"
        style={[
          styles.gridOverlay,
          {
            left: MAP_PADDING,
            top: MAP_PADDING,
            width: mapContentW,
            height: mapContentH,
          },
        ]}
      >
        {vLines.map((x) => (
          <View
            key={`v-${x}`}
            style={[
              styles.gridLine,
              {
                left: x * TILE_PX - gridLineWidth / 2,
                top: 0,
                width: gridLineWidth,
                height: mapContentH,
              },
            ]}
          />
        ))}
        {hLines.map((y) => (
          <View
            key={`h-${y}`}
            style={[
              styles.gridLine,
              {
                left: 0,
                top: y * TILE_PX - gridLineWidth / 2,
                width: mapContentW,
                height: gridLineWidth,
              },
            ]}
          />
        ))}
      </View>
    );
  }, [gridLineWidth, mapContentH, mapContentW, mapHeight, mapWidth]);

  const totalTileCount = mapWidth * mapHeight;

  return (
    <ScreenTransition isVisible={isTransitionVisible}>
      <View style={styles.container}>
      {/* 프로필 선택 */}
      <View style={styles.profileSection}>
        <Text style={styles.sectionTitle}>프로필</Text>
        <View style={styles.profileRow}>
          {[1, 2, 3].map((profileNum) => (
            <Pressable
              key={profileNum}
              style={[
                styles.profileButton,
                selectedProfile === profileNum && styles.profileButtonActive,
              ]}
              onPress={() => {
                setSelectedProfile(profileNum);
                setSelectedTile(null);
              }}
            >
              <Text
                style={[
                  styles.profileText,
                  selectedProfile === profileNum && styles.profileTextActive,
                ]}
              >
                프로필 {profileNum}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* 맵 영역 */}
      <View
        style={[
          styles.mapFrame,
          {
            width: frameW,
            height: frameH,
          },
        ]}
      >
        {SHOW_DEBUG_TEXT ? (
          <Text style={styles.debugText}>
            포탈: {portals.length}개, NPC: {npcs.length}개 | 맵: {mapWidth}x{mapHeight} | 줌: {zoom.toFixed(2)} | 드래그: {isDragging ? 'ON' : 'OFF'} {dragHoverRef.current ? `(${dragHoverRef.current.x},${dragHoverRef.current.y})` : ''} | 프레임: {Math.round(frameW)}x{Math.round(frameH)}
          </Text>
        ) : null}

        <View
          pointerEvents="none"
          style={[
            styles.mapInfoBadge,
            // Debug text가 켜져 있으면 겹치지 않게 조금 아래로 내림
            { top: SHOW_DEBUG_TEXT ? 30 : 8 },
          ]}
        >
          <Text style={styles.mapInfoBadgeText}>
            타일 {mapWidth}×{mapHeight} (총 {totalTileCount})
          </Text>
        </View>

        <View style={styles.mapArea}>
          <View
            style={[
              styles.mapViewport,
              Platform.OS === 'web'
                ? ({ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' } as any)
                : null,
            ]}
            {...webWheelProps}
            {...webDragProps}
            {...responderDragProps}
            // PanResponder handles both map pan and drag-hover updates.
            // Keep it attached even during drag so the hover overlay can follow the pointer.
            {...panResponder.panHandlers}
          >
            <Animated.View
              // NOTE: Changing pointerEvents during an active touch (e.g. right after onLongPress)
              // can terminate the responder chain and break dragging. We only disable during panning.
              pointerEvents={isPanning ? 'none' : 'auto'}
              renderToHardwareTextureAndroid
              shouldRasterizeIOS
              style={[
                styles.map,
                mapTransformStyle,
                Platform.OS === 'web' ? ({ willChange: 'transform' } as any) : null,
              ]}
            >
              {gridOverlay}
              {/* Drag hover highlight + ghost (overlayed so we don't rerender the grid while dragging) */}
              {isDragging ? (
                <>
                  <Animated.View pointerEvents="none" style={[styles.dragHoverOverlay, dragHoverPx.getLayout()]} />
                  <Animated.View pointerEvents="none" style={[styles.dragGhostOverlay, dragGhostPx.getLayout()]}
                  >
                    <Text style={styles.dragGhostText}>
                      {(() => {
                        const d = dragRef.current;
                        if (!d) return '⬚';
                        if (d.kind === 'NPC') return '👤';
                        if (d.kind === 'PLAYER') return '🧑';
                        if (d.kind === 'PORTAL') {
                          const p = (bundle?.portals ?? []).find((pp) => pp.id === d.id);
                          if (!p) return '🌀';
                          return p.kind === 'SHOP_DOOR' ? '🏪' : p.kind === 'DOOR' ? '🚪' : '🌀';
                        }
                        if (d.kind === 'BLOCKER') return '⛔';
                        if (d.kind === 'TILE_BLOCKER') return '⛔';
                        if (d.kind === 'TILE') {
                          return paletteItemById(d.tileId)?.icon ?? '⬛';
                        }
                        return '⬚';
                      })()}
                    </Text>
                  </Animated.View>
                </>
              ) : null}
              {renderWindow
                ? Array.from(
                    { length: Math.max(0, (renderWindow.y1 - renderWindow.y0 + 1) * (renderWindow.x1 - renderWindow.x0 + 1)) },
                    (_, i) => {
                      const w = renderWindow.x1 - renderWindow.x0 + 1;
                      const x = renderWindow.x0 + (i % w);
                      const y = renderWindow.y0 + Math.floor(i / w);

                      const index = y * mapWidth + x;
                      const tileId = mapTiles[index] ?? 0;
                      const isBlocker = !!mapBlockers[index];
                      const portal = portalByPos.get(`${x},${y}`) ?? null;
                      const npc = npcByPos.get(`${x},${y}`) ?? null;
                      const isPlayer = playerPos.x === x && playerPos.y === y;
                      const isDraggedFrom =
                        !!dragRef.current && dragRef.current.startX === x && dragRef.current.startY === y;
                      const showPortalHere =
                        !!portal && !(isDragging && isDraggedFrom && dragRef.current?.kind === 'PORTAL');
                      const showNpcHere = !!npc && !(isDragging && isDraggedFrom && dragRef.current?.kind === 'NPC');
                      const showPlayerHere =
                        isPlayer && !(isDragging && isDraggedFrom && dragRef.current?.kind === 'PLAYER');

                      return (
                        <Pressable
                          key={`${x},${y}`}
                          style={[
                            styles.tile,
                            {
                              position: 'absolute',
                              left: MAP_PADDING + x * TILE_PX,
                              top: MAP_PADDING + y * TILE_PX,
                              backgroundColor: tileFallbackColor(tileId),
                            },
                          ]}
                          onPress={() => handleTilePress(x, y)}
                          delayLongPress={160}
                          onLongPress={(e) => startDragAt(x, y, e)}
                        >
                          {tileId >= 0 && (
                            <TileView
                              tileId={tileId}
                              size={TILE_PX}
                              neighbors={
                                tileId === 90
                                  ? {
                                      n: y > 0 && (mapTiles[(y - 1) * mapWidth + x] ?? 0) === 90,
                                      s: y < mapHeight - 1 && (mapTiles[(y + 1) * mapWidth + x] ?? 0) === 90,
                                      w: x > 0 && (mapTiles[y * mapWidth + (x - 1)] ?? 0) === 90,
                                      e: x < mapWidth - 1 && (mapTiles[y * mapWidth + (x + 1)] ?? 0) === 90,
                                    }
                                  : undefined
                              }
                            />
                          )}
                          {paletteItemById(tileId)?.icon && !portal && !npc && (
                            <Text style={styles.tileIconSmall}>{paletteItemById(tileId)!.icon}</Text>
                          )}
                          {showPlayerHere && <Text style={styles.entity}>🧑</Text>}
                          {showPortalHere && (
                            <Text style={styles.entity}>
                              {portal.kind === 'SHOP_DOOR' ? '🏪' : portal.kind === 'DOOR' ? '🚪' : '🌀'}
                            </Text>
                          )}
                          {showNpcHere && <Text style={styles.entity}>👤</Text>}

                          {isBlocker && (
                            <View pointerEvents="none" style={styles.blockerOverlay}>
                              <View style={[styles.blockerLine, { transform: [{ rotate: '45deg' }] }]} />
                              <View style={[styles.blockerLine, { transform: [{ rotate: '-45deg' }] }]} />
                            </View>
                          )}
                        </Pressable>
                      );
                    }
                  )
                : null}
            </Animated.View>
          </View>

          <View style={styles.mapResizeControls}>
            <Pressable
              style={styles.mapResizeButton}
              disabled={isResizing}
              onPress={() => resizeMap(mapWidth + 2, mapHeight + 2)}
            >
              <Text style={styles.mapResizeText}>+</Text>
            </Pressable>
            <Pressable
              style={styles.mapResizeButton}
              disabled={isResizing}
              onPress={() => resizeMap(mapWidth - 2, mapHeight - 2)}
            >
              <Text style={styles.mapResizeText}>-</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* 타일 선택 영역 */}
      <View style={styles.tileSection}>
        <Text style={styles.sectionTitle}>
          타일 요소 (프로필 {selectedProfile}: {currentTiles.length}개)
        </Text>
        <ScrollView 
          contentContainerStyle={styles.tileGrid}
          showsVerticalScrollIndicator={true}
          nestedScrollEnabled={true}
        >
          {currentTiles.map((tile) => {
            const isSelected = tile.id === selectedTile;
            return (
              <Pressable
                key={tile.id}
                style={[
                  styles.tileButton,
                  { width: TILE_SIZE, height: TILE_SIZE },
                  isSelected && styles.tileButtonActive,
                ]}
                onPress={() => setSelectedTile(tile.id)}
              >
                <View style={[styles.tilePreview, { backgroundColor: palettePreviewColor(tile) }]}>
                  {tile.id === -1 ? (
                    <Text style={styles.tileIcon}>{tile.icon ?? '✖'}</Text>
                  ) : (
                    <TileView tileId={tile.id} size={56} />
                  )}
                  {tile.id !== -1 && tile.icon && (
                    <View style={styles.tileIconOverlay}>
                      <Text style={styles.tileIcon}>{tile.icon}</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.tileName}>{tile.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* 선택된 타일 정보 */}
      {selectedTile !== null && (
        <View style={styles.selectedInfo}>
          <Text style={styles.selectedText}>
            선택됨: {paletteItemById(selectedTile)?.name ?? `타일 ${selectedTile}`}
          </Text>
          <Pressable
            style={styles.applyButton}
            onPress={() => {
              // Changes are persisted as you edit; treat this as “done/apply & close”.
              navigation.goBack();
            }}
          >
            <Text style={styles.applyButtonText}>맵에 적용</Text>
          </Pressable>
        </View>
      )}
    </View>
    </ScreenTransition>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1020',
  },
  profileSection: {
    paddingTop: 16,
    paddingBottom: 12,
    paddingHorizontal: 16,
    backgroundColor: '#0D1428',
    borderBottomWidth: 1,
    borderBottomColor: '#1D2A4D',
  },
  profileRow: {
    flexDirection: 'row',
    gap: 10,
  },
  profileButton: {
    flex: 1,
    paddingVertical: TILE / 2,
    paddingHorizontal: 16,
    borderRadius: 0,
    backgroundColor: '#101A35',
    borderWidth: 2,
    borderColor: '#1D2A4D',
    alignItems: 'center',
  },
  profileButtonActive: {
    backgroundColor: '#1A2645',
    borderColor: '#4C6FFF',
  },
  profileText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7B9C',
  },
  profileTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  categorySection: {
    borderBottomWidth: 2,
    borderBottomColor: '#1D2A4D',
    paddingTop: 20,
    paddingBottom: 16,
    paddingHorizontal: 16,
    backgroundColor: '#101A35',
    maxWidth: 400,
    width: '100%',
    alignSelf: 'center',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#8B9DC3',
    marginBottom: 14,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  categoryButton: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#0B1020',
    borderWidth: 2,
    borderColor: '#1D2A4D',
    // width는 동적으로 설정되므로 여기서 제거
  },
  categoryButtonActive: {
    backgroundColor: '#1A2645',
    borderColor: '#4C6FFF',
  },
  categoryFolder: {
    width: 52,
    height: 52,
    backgroundColor: '#162345',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  categoryFolderActive: {
    backgroundColor: '#1E3A5F',
    borderColor: '#4C6FFF',
  },
  categoryIcon: {
    fontSize: 28,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7B9C',
    textAlign: 'center',
  },
  categoryTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  mapContainer: {
    backgroundColor: '#0B1020',
    paddingBottom: 0,
  },
  mapFrame: {
    alignSelf: 'center',
    backgroundColor: '#0B1020',
    paddingTop: 6,
    paddingBottom: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  mapArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  mapViewport: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  map: {
    padding: MAP_PADDING,
    alignSelf: 'center',
    borderWidth: MAP_BORDER,
    borderColor: '#2A3C68',
  },
  gridOverlay: {
    position: 'absolute',
  },
  gridLine: {
    position: 'absolute',
    backgroundColor: 'rgba(139, 157, 195, 0.18)',
  },
  row: {
    flexDirection: 'row',
  },
  tile: {
    width: TILE_PX,
    height: TILE_PX,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHoverOverlay: {
    position: 'absolute',
    width: TILE_PX,
    height: TILE_PX,
    borderWidth: 2,
    borderColor: 'rgba(255, 209, 102, 0.95)',
    backgroundColor: 'rgba(255, 209, 102, 0.12)',
    borderRadius: 8,
    pointerEvents: 'none',
  },
  dragGhostOverlay: {
    position: 'absolute',
    width: DRAG_GHOST_SIZE,
    height: DRAG_GHOST_SIZE,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  },
  dragGhostText: {
    fontSize: 14,
    opacity: 0.55,
  },
  tileDragHover: {
    borderWidth: 2,
    borderColor: 'rgba(255, 209, 102, 0.95)',
  },
  tileIconSmall: {
    fontSize: 10,
    opacity: 0.5,
  },
  entity: {
    position: 'absolute',
    fontSize: 14,
  },
  dragGhost: {
    opacity: 0.55,
  },
  blockerOverlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockerLine: {
    position: 'absolute',
    width: '140%',
    height: 3,
    backgroundColor: 'rgba(255, 92, 92, 0.72)',
    borderRadius: 2,
  },
  debugText: {
    color: '#8B9DC3',
    fontSize: 11,
    textAlign: 'center',
    paddingVertical: 4,
  },
  mapInfoBadge: {
    position: 'absolute',
    left: 8,
    zIndex: 50,
    elevation: 20,
    backgroundColor: 'rgba(16, 26, 53, 0.78)',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  mapInfoBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  mapResizeControls: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    gap: 8,
    zIndex: 999,
    elevation: 20,
    backgroundColor: 'rgba(16, 26, 53, 0.65)',
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  mapResizeButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#101A35',
    borderWidth: 2,
    borderColor: '#2A3C68',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapResizeText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 18,
  },
  mapResizeTextSmall: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    textAlign: 'center',
  },
  tileSection: {
    maxHeight: 280,
    paddingTop: 6,
    paddingBottom: 8,
    paddingHorizontal: 8,
    backgroundColor: '#101A35',
    borderTopWidth: 0,
    borderTopColor: '#1D2A4D',
    marginTop: -12,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingBottom: 36,
  },
  tileButton: {
    borderRadius: 0,
    backgroundColor: '#101A35',
    borderWidth: 2,
    borderColor: '#2A3C68',
    alignItems: 'center',
    justifyContent: 'center',
    gap: TILE / 2,
    padding: TILE / 2,
    overflow: 'hidden',
  },
  tileButtonActive: {
    borderColor: '#4C6FFF',
    backgroundColor: '#1A2645',
    transform: [{ scale: 1.05 }],
  },
  tilePreview: {
    width: '100%',
    height: 62,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1D2A4D',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
    marginTop: 2,
    padding: 0,
  },
  tileIcon: {
    fontSize: 36,
  },
  tileIconOverlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#8B9DC3',
    textAlign: 'center',
  },
  selectedInfo: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#1A2645',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderTopWidth: 2,
    borderTopColor: '#4C6FFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectedText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    flex: 1,
  },
  applyButton: {
    backgroundColor: '#4C6FFF',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  applyButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
