import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import type { ActionId, Keybinds } from '../storage/keybindStorage';
import { DEFAULT_KEYBINDS, loadKeybinds, resetKeybinds, saveKeybinds } from '../storage/keybindStorage';
import { DEFAULT_SCENE_ID } from '../data/defaultContent';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { PixelImage } from '../components/PixelImage';
import { DotArtView } from '../components/DotArtView';
import { SkiaTileMapView } from '../components/SkiaTileMapView';
import { TileView } from '../components/TileView';
import type { PortalKind, ScenePortal, UgcNpc } from '../types/ugc';
import { resolveBundledImageSource } from '../utils/bundledImages';
import type { EncounterLocationContext } from '../services/openai/chatgpt';
import { MiniMap } from '../components/MiniMap';
import {
  buildPlayerCharacterPixels,
  DEFAULT_PLAYER_CHARACTER,
  getPlayerDotPalette,
  loadPlayerCharacter,
  PLAYER_CHARACTER_SIZE,
  type PlayerCharacterData,
} from '../storage/playerCharacterStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'Game'>;

type Pos = { x: number; y: number };
type Dir = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

// Visual scale (used for debug/info text)
const FRAME = 16;
const VIEW_TILES_W = 14;
const VIEW_TILES_H = 10;
// 짝수 타일 뷰포트(14x10)에서 플레이어를 화면 정중앙 타일에 오게 하기 위한
// 반 타일 오프셋(좌/우, 상/하에 0.5타일씩 보이게)
const VIEW_HALF_TILE_OFFSET_X = 0.5;
const VIEW_HALF_TILE_OFFSET_Y = 0.5;

// Player sprite: make it taller than a single tile to avoid "standing on 4-tile intersection" vibe.
const PLAYER_SPRITE_TILES_H = 1.5;
const DEFAULT_PLAYER_PIXELS = buildPlayerCharacterPixels(PLAYER_CHARACTER_SIZE);
const DEFAULT_PLAYER_PALETTE = getPlayerDotPalette(DEFAULT_PLAYER_CHARACTER);
function getPlayerSpriteSize(size: number): number {
  const base = Math.max(1, Math.round(size * PLAYER_SPRITE_TILES_H));
  return base % 2 === size % 2 ? base : base + 1;
}
function portalKind(portal: ScenePortal | null | undefined): PortalKind | undefined {
  if (!portal) return undefined;
  return portal.kind ?? 'VORTEX';
}

function PlayerSprite({
  dir,
  phase,
  size,
  pixels,
  palette,
}: {
  dir: Dir;
  phase: 0 | 1;
  size: number;
  pixels?: string;
  palette?: readonly string[];
}) {
  // Keep the crop centered on whole pixels:
  // if `size` is odd (e.g. 25px) and `spriteSize` is even (e.g. 48px), centering would land on .5px.
  // Matching parity keeps the centered offset integral and reduces perceived horizontal drift.
  const spriteSize = getPlayerSpriteSize(size);
  const dotPixelSize = Math.max(1, Math.floor(spriteSize / PLAYER_CHARACTER_SIZE));
  const appliedPixels = pixels ?? DEFAULT_PLAYER_PIXELS;
  const appliedPalette = palette ?? DEFAULT_PLAYER_PALETTE;

  // NOTE: 현재 플레이어 스프라이트는 단일 이미지(크롭/프레임 선택 없음).
  // Tall 캐릭터 느낌은 “확대 + 가로 크롭”으로 구현.
  return (
    <View
      pointerEvents="none"
      style={[
        styles.playerSpriteRoot,
        {
          width: size,
          height: spriteSize,
          opacity: dir === 'UP' ? 0.98 : 1,
          transform: phase === 1 ? [{ translateY: 1 }] : undefined,
        },
      ]}
    >
      <DotArtView
        pixels={appliedPixels}
        size={PLAYER_CHARACTER_SIZE}
        pixelSize={dotPixelSize}
        colors={appliedPalette}
      />
    </View>
  );
}

function NpcSprite({ npc, dir, phase }: { npc: UgcNpc; dir: Dir; phase: 0 | 1 }) {
  const isClerk = npc.role === 'CLERK';
  const walk = phase === 1;
  const legUp = dir === 'UP';

  return (
    <View pointerEvents="none" style={styles.npcSpriteRoot}>
      <View style={styles.npcShadow} />

      <View style={[styles.npcBody, isClerk ? styles.npcBodyClerk : styles.npcBodyNeutral]} />
      {isClerk && (
        <>
          <View style={styles.npcApron} />
          <View style={styles.npcApronStripe} />
        </>
      )}

      <View style={[styles.npcLegLeft, walk ? styles.npcLegLeftA : null, legUp ? styles.npcLegUp : null]} />
      <View style={[styles.npcLegRight, walk ? styles.npcLegRightA : null, legUp ? styles.npcLegUp : null]} />

      <View style={styles.npcHead} />
      <View style={styles.npcHair} />
    </View>
  );
}

function PortalSprite({ kind }: { kind: PortalKind }) {
  const vortexSpin = React.useRef(new Animated.Value(0)).current;
  const vortexPulse = React.useRef(new Animated.Value(0)).current;
  const vortexOrbit = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (kind !== 'VORTEX') return;

    vortexSpin.setValue(0);
    vortexPulse.setValue(0);
    vortexOrbit.setValue(0);

    const spin = Animated.loop(
      Animated.timing(vortexSpin, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== 'web',
      })
    );

    const orbit = Animated.loop(
      Animated.timing(vortexOrbit, {
        toValue: 1,
        duration: 980,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== 'web',
      })
    );

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(vortexPulse, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(vortexPulse, {
          toValue: 0,
          duration: 420,
          easing: Easing.in(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );

    spin.start();
    orbit.start();
    pulse.start();

    return () => {
      spin.stop();
      orbit.stop();
      pulse.stop();
    };
  }, [kind, vortexOrbit, vortexPulse, vortexSpin]);

  if (kind === 'SHOP_DOOR') {
    return (
      <View pointerEvents="none" style={styles.portalSpriteRoot}>
        <View style={styles.portalShopFrame} />
        <View style={styles.portalShopAwning} />
        <View style={styles.portalShopAwningStripe} />
        <View style={styles.portalShopDoor} />
        <View style={styles.portalShopHandle} />
      </View>
    );
  }

  if (kind === 'DOOR') {
    return (
      <View pointerEvents="none" style={styles.portalSpriteRoot}>
        <View style={styles.portalDoorFrame} />
        <View style={styles.portalDoor} />
        <View style={styles.portalDoorKnob} />
      </View>
    );
  }

  // VORTEX
  const spinRotate = vortexSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const orbitRotate = vortexOrbit.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const pulseScale = vortexPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.14],
  });
  const pulseOpacity = vortexPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1],
  });
  const glowOpacity = vortexPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.25, 0.55],
  });

  return (
    <View pointerEvents="none" style={styles.portalSpriteRoot}>
      <Animated.View style={[styles.portalVortexGlow, { opacity: glowOpacity }]} />

      <Animated.View style={[styles.portalVortexOrbit, { transform: [{ rotate: orbitRotate }] }]}>
        <View style={styles.portalVortexDotA} />
        <View style={styles.portalVortexDotB} />
      </Animated.View>

      <Animated.View
        style={[
          styles.portalVortexOuter,
          {
            opacity: pulseOpacity,
            transform: [{ scale: pulseScale }],
          },
        ]}
      />

      <Animated.View
        style={[
          styles.portalVortexInner,
          {
            transform: [{ rotate: spinRotate }],
          },
        ]}
      />

      <Animated.View style={[styles.portalVortexCore, { opacity: pulseOpacity }]} />
    </View>
  );
}

type TileCellProps = {
  size: number;
  tileId: number;
  isWall: boolean;
  isPortal: boolean;
  portalKind?: PortalKind;
  isNpc: boolean;
  npc?: UgcNpc | null;
  npcSpriteSrc?: any | null;
  isPlayer: boolean;
  playerDir: Dir;
  playerWalkPhase: 0 | 1;
  tileNeighbors?: { n?: boolean; e?: boolean; s?: boolean; w?: boolean };
};

const TileCell = React.memo(
  function TileCell({
    size,
    tileId,
    isWall,
    isPortal,
    portalKind,
    isNpc,
    npc,
    npcSpriteSrc,
    isPlayer,
    playerDir,
    playerWalkPhase,
    tileNeighbors,
  }: TileCellProps) {
    return (
      <View
        style={[
          styles.tile,
          { width: size, height: size },
          { backgroundColor: tileColor(tileId) },
          isWall && styles.wallTile,
          isPortal && styles.portalTile,
          isNpc && styles.npcTile,
          isPlayer && styles.playerTile,
        ]}
      >
        {!isWall && tileId >= 0 && (
          <TileView tileId={tileId} size={size} neighbors={tileNeighbors as any} />
        )}
        {isPortal && <PortalSprite kind={portalKind ?? 'VORTEX'} />}
        {isNpc &&
          (npcSpriteSrc ? (
            <View style={styles.npcSprite}>
              <PixelImage source={npcSpriteSrc} width={size} height={size} />
            </View>
          ) : npc ? (
            <NpcSprite npc={npc} dir={'DOWN'} phase={0} />
          ) : null)}
        {isPlayer && <PlayerSprite dir={playerDir} phase={playerWalkPhase} size={size} />}
      </View>
    );
  },
  (prev, next) => {
    if (prev.size !== next.size) return false;
    if (prev.tileId !== next.tileId) return false;
    if (prev.isWall !== next.isWall) return false;
    if (prev.isPortal !== next.isPortal) return false;
    if (prev.portalKind !== next.portalKind) return false;
    if (prev.isNpc !== next.isNpc) return false;
    if (prev.npcSpriteSrc !== next.npcSpriteSrc) return false;
    if (prev.isPlayer !== next.isPlayer) return false;
    if (prev.isNpc) {
      if (prev.npc?.id !== next.npc?.id) return false;
      if (prev.npc?.role !== next.npc?.role) return false;
    }
    if (prev.isPlayer || next.isPlayer) {
      if (prev.playerDir !== next.playerDir) return false;
      if (prev.playerWalkPhase !== next.playerWalkPhase) return false;
    }

    // Only relevant for auto-tiling tiles (e.g. dirt path 90)
    if (prev.tileId === 90 || next.tileId === 90) {
      const a = prev.tileNeighbors ?? {};
      const b = next.tileNeighbors ?? {};
      if (!!a.n !== !!b.n) return false;
      if (!!a.e !== !!b.e) return false;
      if (!!a.s !== !!b.s) return false;
      if (!!a.w !== !!b.w) return false;
    }
    return true;
  }
);

function PixelArrow({ dir }: { dir: Dir }) {
  const color = '#FFFFFF';
  const px = 3;
  const pattern: string[] =
    dir === 'UP'
      ? ['...#...', '..###..', '.#####.', '...#...', '...#...', '...#...', '...#...']
      : dir === 'DOWN'
        ? ['...#...', '...#...', '...#...', '...#...', '.#####.', '..###..', '...#...']
        : dir === 'LEFT'
          ? ['...#...', '..##...', '.###...', '#######', '.###...', '..##...', '...#...']
          : ['...#...', '...##..', '...###.', '#######', '...###.', '...##..', '...#...'];

  return (
    <View style={{ width: px * 7, height: px * 7 }} pointerEvents="none">
      {pattern.map((row, y) => (
        <View key={y} style={{ flexDirection: 'row' }}>
          {Array.from(row).map((ch, x) => (
            <View
              key={x}
              style={{
                width: px,
                height: px,
                backgroundColor: ch === '#' ? color : 'transparent',
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const ACTIONS: ActionId[] = [
  'MOVE_UP',
  'MOVE_DOWN',
  'MOVE_LEFT',
  'MOVE_RIGHT',
  'TALK_PLAYER_FIRST',
  'TALK_NPC_FIRST',
  'PTT',
  'TOGGLE_SCROLL',
];

function actionLabel(action: ActionId): string {
  switch (action) {
    case 'MOVE_UP':
      return 'Up';
    case 'MOVE_DOWN':
      return 'Down';
    case 'MOVE_LEFT':
      return 'Left';
    case 'MOVE_RIGHT':
      return 'Right';
    case 'TALK_PLAYER_FIRST':
      return '먼저 말걸기';
    case 'TALK_NPC_FIRST':
      return 'NPC 먼저';
    case 'PTT':
      return 'Hold To Talk';
    case 'TOGGLE_SCROLL':
      return 'Fullscreen Scroll';
  }
}

function codeLabel(code: string): string {
  if (!code) return '(unset)';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'Space') return 'Space';
  if (code === 'Backquote') return '`';
  if (code === 'Enter') return 'Enter';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

function tileColor(tileId: number): string {
  // 포켓몬 타일셋 PNG에서 추출한 실제 색상 기반 팔레트
  if (tileId < 0) return '#1a1a2e'; // void
  if (tileId === 0) return '#78A860'; // floor (실외=잔디)
  if (tileId === 1) return '#606078'; // wall
  if (tileId === 2) return '#4878D8'; // water
  if (tileId === 3 || tileId === 4 || tileId === 15) return '#78A860'; // grass/flower/park
  if (tileId === 5) return '#78A860'; // bush (잔디 배경)
  if (tileId === 6) return '#78A860'; // rock (잔디 배경)
  if (tileId === 7) return '#78A860'; // tree (잔디 배경)
  if (tileId >= 100 && tileId <= 103) return '#78A860'; // 큰나무 (잔디 배경)
  if (tileId >= 110 && tileId <= 113) return '#78A860'; // 큰바위 (잔디 배경)
  if (tileId === 90 || tileId === 93) return '#C0B048'; // dirt
  if (tileId === 91) return '#787880'; // stone
  if (tileId === 92) return '#D8E0E0'; // chair
  return '#D8E0E0'; // default floor
}

function findActionByCode(code: string, binds: Keybinds): ActionId | null {
  for (const a of ACTIONS) {
    if (binds[a] === code) return a;
  }
  return null;
}

export function GameScreen({ navigation, route }: Props) {
  const windowDims = useWindowDimensions();
  const { bundle, isLoading, error, resetDefault } = useUgcLibrary();
  const [player, setPlayer] = useState<Pos>({ x: 5, y: 9 });
  const playerRef = useRef<Pos>({ x: 5, y: 9 });
  const [playerDir, setPlayerDir] = useState<Dir>('DOWN');
  const [playerWalkPhase, setPlayerWalkPhase] = useState<0 | 1>(0);
  const [isMovingUi, setIsMovingUi] = useState(false);
  // World scrolling offset in tile units (x/y are -1..1 during a step, reset to 0 at rest)
  const stepAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // Player offset in tile units (used when camera is clamped at edges)
  const playerAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // Web 전용: 정수 픽셀 오프셋(지터 최소화)
  const [webStepOffsetPx, setWebStepOffsetPx] = useState<Pos>({ x: 0, y: 0 });
  const [webPlayerOffsetPx, setWebPlayerOffsetPx] = useState<Pos>({ x: 0, y: 0 });
  const moveRafRef = useRef<number | null>(null);
  const webMoveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tileSizePxRef = useRef<number>(32);
  const cameraAnchorRef = useRef<Pos>({ x: 5, y: 9 });
  const [sceneId, setSceneId] = useState<string>(route.params?.startSceneId ?? DEFAULT_SCENE_ID);
  const sceneIdRef = useRef<string>(sceneId);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;

  const [isBattleTransitioning, setIsBattleTransitioning] = useState(false);
  const battle = useRef(new Animated.Value(0)).current;

  const [keybinds, setKeybinds] = useState<Keybinds>(DEFAULT_KEYBINDS);
  const [keybindsOpen, setKeybindsOpen] = useState(false);
  const [capturing, setCapturing] = useState<ActionId | null>(null);

  const [mapAreaSize, setMapAreaSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [playerCharacter, setPlayerCharacter] = useState<PlayerCharacterData>(DEFAULT_PLAYER_CHARACTER);
  const playerCharacterPixels = useMemo(() => buildPlayerCharacterPixels(PLAYER_CHARACTER_SIZE), []);
  const playerCharacterPalette = useMemo(() => getPlayerDotPalette(playerCharacter), [playerCharacter]);

  // Portal label sizing (must be declared before any early returns)
  const [portalTextMeasuredW, setPortalTextMeasuredW] = useState<number | null>(null);

  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  useEffect(() => {
    sceneIdRef.current = sceneId;
  }, [sceneId]);

  useFocusEffect(
    React.useCallback(() => {
      let mounted = true;
      loadPlayerCharacter()
        .then((data) => {
          if (!mounted) return;
          setPlayerCharacter(data);
        })
        .catch(() => {
          // ignore
        });
      return () => {
        mounted = false;
      };
    }, [])
  );

  useEffect(() => {
    const startSceneId = route.params?.startSceneId;
    if (!startSceneId) return;
    if (startSceneId === sceneIdRef.current) return;

    const startX = route.params?.startX;
    const startY = route.params?.startY;
    if (typeof startX === 'number' && typeof startY === 'number') {
      const next = { x: startX, y: startY };
      playerRef.current = next;
      setPlayer(next);
    } else {
      const next = { x: 5, y: 9 };
      playerRef.current = next;
      setPlayer(next);
    }
    setPlayerDir('DOWN');
    setPlayerWalkPhase(0);
    setSceneId(startSceneId);
  }, [route.params?.startSceneId, route.params?.startX, route.params?.startY]);

  const scene = bundle?.scenes.find((s) => s.id === sceneId) ?? bundle?.scenes[0];
  const map = bundle?.maps.find((m) => m.id === scene?.mapId);
  const npcs = useMemo(
    () => (bundle?.npcs ?? []).filter((n) => n.sceneId === (scene?.id ?? '')),
    [bundle, scene?.id]
  );

  const npcByPos = useMemo(() => {
    const map = new Map<string, UgcNpc>();
    for (const npc of npcs) map.set(`${npc.x},${npc.y}`, npc);
    return map;
  }, [npcs]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let mounted = true;
    loadKeybinds()
      .then((loaded) => {
        if (!mounted) return;
        setKeybinds(loaded);
      })
      .catch(() => {
        // ignore
      });

    return () => {
      mounted = false;
    };
  }, []);

  // Web: capture a key for the selected action
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!keybindsOpen) return;
    if (!capturing) return;

    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        setCapturing(null);
        return;
      }

      const picked = e.code || e.key;
      if (!picked) return;
      e.preventDefault();

      setKeybinds((prev) => {
        const next = { ...prev };
        const prevForAction = next[capturing];

        // If another action already uses this key, swap to keep bindings unique.
        for (const a of ACTIONS) {
          if (a !== capturing && next[a] === picked) {
            // Allow Talk and Hold-to-talk to intentionally share a key.
            const isTalkAction = a === 'TALK_PLAYER_FIRST' || a === 'TALK_NPC_FIRST';
            const capturingIsTalk =
              capturing === 'TALK_PLAYER_FIRST' || capturing === 'TALK_NPC_FIRST';
            const allowDuplicate =
              (capturingIsTalk && a === 'PTT') || (capturing === 'PTT' && isTalkAction);
            if (allowDuplicate) continue;
            next[a] = prevForAction;
          }
        }

        next[capturing] = picked;
        void saveKeybinds(next);
        return next;
      });

      setCapturing(null);
    };

    window.addEventListener('keydown', handler, { passive: false });
    return () => window.removeEventListener('keydown', handler);
  }, [capturing, keybindsOpen]);

  const portals = useMemo(
    () => (bundle?.portals ?? []).filter((p) => p.fromSceneId === (scene?.id ?? '')),
    [bundle?.portals, scene?.id]
  );

  const portalByPos = useMemo(() => {
    const map = new Map<string, ScenePortal>();
    for (const p of portals) map.set(`${p.fromX},${p.fromY}`, p);
    return map;
  }, [portals]);

  const portalHere = useMemo(() => {
    return portalByPos.get(`${player.x},${player.y}`) ?? null;
  }, [player.x, player.y, portalByPos]);

  // Show portal label ONLY when the player is exactly on the portal tile.
  const portalLabelDestSceneName = useMemo(() => {
    if (!portalHere) return undefined;
    return (bundle?.scenes ?? []).find((s) => s.id === portalHere.toSceneId)?.name;
  }, [bundle?.scenes, portalHere]);

  const portalLabelText = useMemo(() => {
    const base = portalHere?.label || '포탈';
    // 라벨과 목적지 씬 이름이 같으면 중복 표시 안 함
    if (!portalLabelDestSceneName || portalLabelDestSceneName === base) {
      return `→ ${base}`;
    }
    return `${base} → ${portalLabelDestSceneName}`;
  }, [portalHere?.label, portalLabelDestSceneName]);

  useEffect(() => {
    // Re-measure when the shown portal changes
    setPortalTextMeasuredW(null);
  }, [portalHere?.id, portalLabelText]);

  const canTalkNpc = useMemo(() => {
    return (
      npcByPos.get(`${player.x},${player.y - 1}`) ??
      npcByPos.get(`${player.x},${player.y + 1}`) ??
      npcByPos.get(`${player.x - 1},${player.y}`) ??
      npcByPos.get(`${player.x + 1},${player.y}`) ??
      null
    );
  }, [npcByPos, player.x, player.y]);

  const encounterLocationContext: EncounterLocationContext | undefined = useMemo(() => {
    if (!canTalkNpc) return undefined;
    return {
      npcId: canTalkNpc.id,
      npcName: canTalkNpc.name,
      npcRole: canTalkNpc.role,
      sceneId: scene?.id,
      sceneName: scene?.name,
      sceneType: scene?.type,
      mapId: map?.id,
      mapName: map?.name,
      position: { x: canTalkNpc.x, y: canTalkNpc.y },
      playerPosition: { x: player.x, y: player.y },
    };
  }, [canTalkNpc, map?.id, map?.name, player.x, player.y, scene?.id, scene?.name, scene?.type]);

  const encounterId = useMemo(() => {
    if (!canTalkNpc) return null;
    if (canTalkNpc.encounterId) return canTalkNpc.encounterId;
    const encounters = bundle?.encounters ?? [];
    if (canTalkNpc.role === 'SECURITY') {
      const sec = encounters.find((e) => e.id === 'encounter_security_1' || e.npcName?.toLowerCase() === 'security');
      if (sec) return sec.id;
    }
    if (canTalkNpc.role === 'CLERK') {
      const clerk = encounters.find((e) => e.id === 'encounter_burger_1' || e.npcName?.toLowerCase() === 'clerk');
      if (clerk) return clerk.id;
    }
    return encounters[0]?.id ?? null;
  }, [bundle?.encounters, canTalkNpc]);

  const startEncounterTransition = React.useCallback(
    (mode: 'player' | 'npc') => {
      if (!encounterId) return;
      if (isBattleTransitioning) return;
      if (isTransitioning) return;

      setIsBattleTransitioning(true);
      battle.stopAnimation();
      battle.setValue(0);

      Animated.timing(battle, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        navigation.navigate('Encounter', { encounterId, startMode: mode, locationContext: encounterLocationContext });
        // When navigating away, this screen will usually unmount.
        // If it stays mounted (e.g., fast back), reset gracefully.
        battle.setValue(0);
        setIsBattleTransitioning(false);
      });
    },
    [battle, encounterId, encounterLocationContext, isBattleTransitioning, isTransitioning, navigation]
  );

  const transitionToRef = useRef<(to: { sceneId: string; x: number; y: number }) => Promise<void>>(async () => {});
  const transitionTo = async (to: { sceneId: string; x: number; y: number }) => {
    if (isTransitioning) return;

    console.log('[transitionTo]', to, {
      bundleScenes: bundle?.scenes.map((s) => s.id),
      bundlePortals: bundle?.portals?.length,
    });

    // ── 안전장치: 목적지 씬/맵이 번들에 없으면 전환 취소 ──
    const destScene = bundle?.scenes.find((s) => s.id === to.sceneId);
    const destMap = destScene ? bundle?.maps.find((m) => m.id === destScene.mapId) : null;
    if (!destScene || !destMap) {
      console.warn(`[transitionTo] 목적지 씬을 찾을 수 없음: ${to.sceneId}`, {
        availableScenes: bundle?.scenes.map((s) => s.id),
      });
      return;
    }

    // 좌표가 맵 범위를 벗어나면 보정
    const safeX = Math.max(0, Math.min(destMap.width - 1, to.x));
    const safeY = Math.max(0, Math.min(destMap.height - 1, to.y));
    to = { ...to, x: safeX, y: safeY };
    if (moveRafRef.current != null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    if (webMoveTimerRef.current) {
      clearTimeout(webMoveTimerRef.current);
      webMoveTimerRef.current = null;
    }
    stepAnim.stopAnimation();
    stepAnim.setValue({ x: 0, y: 0 });
    playerAnim.stopAnimation();
    playerAnim.setValue({ x: 0, y: 0 });
    setWebStepOffsetPx({ x: 0, y: 0 });
    setWebPlayerOffsetPx({ x: 0, y: 0 });
    setIsMovingUi(false);
    setIsTransitioning(true);
    fade.setValue(0);

    await new Promise<void>((resolve) =>
      Animated.timing(fade, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }).start(() => resolve())
    );

    setSceneId(to.sceneId);
    const next = { x: to.x, y: to.y };
    playerRef.current = next;
    setPlayer(next);
    setPlayerDir('DOWN');
    setPlayerWalkPhase(0);

    await new Promise<void>((resolve) =>
      Animated.timing(fade, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }).start(() => resolve())
    );
    setIsTransitioning(false);
  };
  // 항상 최신 transitionTo를 ref에 저장 (클로저 문제 방지)
  transitionToRef.current = transitionTo;

  const pickSpawnNearPortal = React.useCallback(
    (to: { sceneId: string; x: number; y: number }) => {
      const destScene = bundle?.scenes.find((s) => s.id === to.sceneId) ?? null;
      const destMap = bundle?.maps.find((m) => m.id === (destScene?.mapId ?? '')) ?? null;
      if (!destScene || !destMap) return to;

      const isWalkable = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= destMap.width || y >= destMap.height) return false;
        const idx = y * destMap.width + x;
        const tile = destMap.tiles[idx] ?? 0;
        if (tile === 1) return false; // wall
        const npcHit = (bundle?.npcs ?? []).some((n) => n.sceneId === destScene.id && n.x === x && n.y === y);
        if (npcHit) return false;
        return true;
      };

      // Spawn directly on the portal tile (문 바로 앞)
      return to;
    },
    [bundle]
  );

  const transitionViaPortal = React.useCallback(
    (portal: ScenePortal) => {
      // ref를 통해 항상 최신 transitionTo를 호출 (클로저 문제 방지)
      const dest = { sceneId: portal.toSceneId, x: portal.toX, y: portal.toY };
      void transitionToRef.current(dest);
    },
    []
  );

  type DirVec = { dx: number; dy: number };
  const heldDirRef = useRef<DirVec | null>(null);
  const queuedDirRef = useRef<DirVec | null>(null);

  const isMovingRef = useRef(false);
  const moveFromRef = useRef<Pos>({ x: 0, y: 0 });
  const moveToRef = useRef<Pos>({ x: 0, y: 0 });
  const movePortalRef = useRef<ScenePortal | null>(null);


  const stopMoveAnim = React.useCallback(() => {
    if (moveRafRef.current != null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    if (webMoveTimerRef.current) {
      clearTimeout(webMoveTimerRef.current);
      webMoveTimerRef.current = null;
    }
    stepAnim.stopAnimation();
    stepAnim.setValue({ x: 0, y: 0 });
    playerAnim.stopAnimation();
    playerAnim.setValue({ x: 0, y: 0 });
    setWebStepOffsetPx({ x: 0, y: 0 });
    setWebPlayerOffsetPx({ x: 0, y: 0 });
    isMovingRef.current = false;
    queuedDirRef.current = null;
    movePortalRef.current = null;
    setIsMovingUi(false);
  }, [playerAnim, stepAnim]);

  const computeCamera = React.useCallback(
    (pos: Pos) => {
      if (!map) return { x: 0, y: 0 };
      const targetX = pos.x - Math.floor(VIEW_TILES_W / 2);
      const targetY = pos.y - Math.floor(VIEW_TILES_H / 2);

      const x =
        map.width <= VIEW_TILES_W
          ? Math.floor((map.width - VIEW_TILES_W) / 2)
          : Math.max(0, Math.min(Math.max(0, map.width - VIEW_TILES_W), targetX));

      const y =
        map.height <= VIEW_TILES_H
          ? Math.floor((map.height - VIEW_TILES_H) / 2)
          : Math.max(0, Math.min(Math.max(0, map.height - VIEW_TILES_H), targetY));

      return { x, y };
    },
    [map]
  );

  const setFacing = React.useCallback((dx: number, dy: number) => {
    if (dx === 1) setPlayerDir('RIGHT');
    else if (dx === -1) setPlayerDir('LEFT');
    else if (dy === 1) setPlayerDir('DOWN');
    else if (dy === -1) setPlayerDir('UP');
  }, []);

  const tryStartStep = React.useCallback(
    (dx: number, dy: number) => {
      if (!map) return;
      if (isTransitioning) return;
      if (isBattleTransitioning) return;

      const cur = playerRef.current;

      const width = map.width;
      const height = map.height;

      const nextX = cur.x + dx;
      const nextY = cur.y + dy;

      if (nextX < 0 || nextY < 0 || nextX >= width || nextY >= height) return;

      const nextIdx = nextY * width + nextX;
      const tileId = map.tiles[nextIdx] ?? 0;
      const isBlocked = !!map.blockers?.[nextIdx];

      // Cannot enter NPC tile
      if (npcByPos.has(`${nextX},${nextY}`)) return;

      // Portals are allowed even if the tile is accidentally a wall.
      const portal = portalByPos.get(`${nextX},${nextY}`) ?? null;

      if (!portal) {
        if (isBlocked) return;
        // 장애물 타일: 벽, 물, 나무, 바위, 덤불, 건물, 지붕, 울타리, 집, 상점, 학교
        const OBSTACLE_TILES = new Set([1, 2, 5, 6, 7, 10, 11, 12, 13, 14, 100, 101, 102, 103, 110, 111, 112, 113]);
        if (OBSTACLE_TILES.has(tileId)) return;
      }

      // Pokemon-like smooth tile step:
      // - camera moves when possible
      // - if camera is clamped, player sprite moves inside viewport
      stopMoveAnim();
      isMovingRef.current = true;
      moveFromRef.current = { x: cur.x, y: cur.y };
      moveToRef.current = { x: nextX, y: nextY };
      movePortalRef.current = portal;

      const from = { x: cur.x, y: cur.y };
      const to = { x: nextX, y: nextY };
      const camFrom = computeCamera(from);
      const camTo = computeCamera(to);

      const camStepX = camFrom.x - camTo.x;
      const camStepY = camFrom.y - camTo.y;
      const cameraMoves = camStepX !== 0 || camStepY !== 0;

      cameraAnchorRef.current = from;
      setIsMovingUi(Platform.OS !== 'web');
      stepAnim.setValue({ x: 0, y: 0 });
      playerAnim.setValue({ x: 0, y: 0 });
      setWebStepOffsetPx({ x: 0, y: 0 });
      setWebPlayerOffsetPx({ x: 0, y: 0 });

      // 웹 이동 속도 추가 상향(156ms -> 144ms)
      const moveDuration = 144;
      const moveEasing = Easing.linear;

      const finishStep = () => {
        // IMPORTANT: commit logical position first, then clear visual offsets.
        // (offset을 먼저 0으로 되돌리면 web에서 한 프레임 "잔상/되감김"처럼 보일 수 있음)
        playerRef.current = to;
        setPlayer(to);
        setPlayerWalkPhase((prev) => (prev === 0 ? 1 : 0));

        if (Platform.OS === 'web') {
          // 웹은 카메라 기준점(player/camera)이 같은 프레임에서 바뀌므로,
          // 오프셋을 즉시 0으로 돌려야 "반대 방향으로 잠깐 튀었다가 복귀" 현상을 막을 수 있다.
          setIsMovingUi(false);
          stepAnim.setValue({ x: 0, y: 0 });
          playerAnim.setValue({ x: 0, y: 0 });
          setWebStepOffsetPx({ x: 0, y: 0 });
          setWebPlayerOffsetPx({ x: 0, y: 0 });

          // 웹: 포탈(문) 타일에 올라서면 즉시 전환
          const landedPortal = movePortalRef.current;
          movePortalRef.current = null;
          if (landedPortal) {
            queuedDirRef.current = null;
            heldDirRef.current = null;
            if (webMoveTimerRef.current) {
              clearTimeout(webMoveTimerRef.current);
              webMoveTimerRef.current = null;
            }
            isMovingRef.current = false;
            transitionViaPortal(landedPortal);
            return;
          }

          // 웹은 키 repeat 입력이 빠르므로, 쿨다운 동안 다음 스텝을 막아 속도를 제어한다.
          if (webMoveTimerRef.current) {
            clearTimeout(webMoveTimerRef.current);
          }
          webMoveTimerRef.current = setTimeout(() => {
            webMoveTimerRef.current = null;
            isMovingRef.current = false;

            // 멈칫임 줄이기: 쿨다운 끝나자마자 다음 방향으로 즉시 이어가기
            const next = queuedDirRef.current ?? heldDirRef.current;
            queuedDirRef.current = null;
            if (next) {
              setFacing(next.dx, next.dy);
              tryStartStep(next.dx, next.dy);
            }
          }, moveDuration);
          return;
        } else {
          setIsMovingUi(false);
          isMovingRef.current = false;
          requestAnimationFrame(() => {
            stepAnim.setValue({ x: 0, y: 0 });
            playerAnim.setValue({ x: 0, y: 0 });
            setWebStepOffsetPx({ x: 0, y: 0 });
            setWebPlayerOffsetPx({ x: 0, y: 0 });
          });
        }

        const landedPortal = movePortalRef.current;
        movePortalRef.current = null;
        if (landedPortal) {
          queuedDirRef.current = null;
          heldDirRef.current = null;
          transitionViaPortal(landedPortal);
          return;
        }

        const next = queuedDirRef.current ?? heldDirRef.current;
        queuedDirRef.current = null;
        if (next) {
          setFacing(next.dx, next.dy);
          tryStartStep(next.dx, next.dy);
        }
      };

      if (Platform.OS === 'web') {
        // 웹: 중간 보간을 없애고 타일 단위로 확정 이동 (지터 최소화)
        finishStep();
      } else {
        const movementAnim = cameraMoves
          ? Animated.timing(stepAnim, {
              toValue: { x: camStepX, y: camStepY },
              duration: moveDuration,
              easing: moveEasing,
              useNativeDriver: true,
            })
          : Animated.timing(playerAnim, {
              toValue: { x: dx, y: dy },
              duration: moveDuration,
              easing: moveEasing,
              useNativeDriver: true,
            });

        movementAnim.start(() => {
          finishStep();
        });
      }
    },
    [computeCamera, isBattleTransitioning, isTransitioning, map, npcByPos, playerAnim, portalByPos, setFacing, stepAnim, stopMoveAnim, transitionViaPortal]
  );

  const requestStep = React.useCallback(
    (dx: number, dy: number) => {
      setFacing(dx, dy);
      if (isTransitioning) return;
      if (isBattleTransitioning) return;
      if (isMovingRef.current) {
        if (Platform.OS === 'web') {
          // 웹은 이동 중 입력을 버리지 않고 다음 방향으로 예약해 둔다.
          queuedDirRef.current = { dx, dy };
          return;
        }
        queuedDirRef.current = { dx, dy };
        return;
      }
      tryStartStep(dx, dy);
    },
    [isBattleTransitioning, isTransitioning, setFacing, tryStartStep]
  );

  const holdDirStart = React.useCallback(
    (dx: number, dy: number) => {
      heldDirRef.current = { dx, dy };
      requestStep(dx, dy);
    },
    [requestStep]
  );

  const holdDirEnd = React.useCallback((dx: number, dy: number) => {
    const held = heldDirRef.current;
    if (held && held.dx === dx && held.dy === dy) {
      heldDirRef.current = null;
    }
    queuedDirRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopMoveAnim();
    };
  }, [stopMoveAnim]);

  // Web: keybinds move/talk (avoid scroll + avoid moving when screen is not focused)
  useFocusEffect(
    React.useCallback(() => {
      if (Platform.OS !== 'web') return;
      if (keybindsOpen) return;
      if (capturing) return;
      if (isBattleTransitioning) return;

      const actionToDir = (action: string): DirVec | null => {
        if (action === 'MOVE_UP') return { dx: 0, dy: -1 };
        if (action === 'MOVE_DOWN') return { dx: 0, dy: 1 };
        if (action === 'MOVE_LEFT') return { dx: -1, dy: 0 };
        if (action === 'MOVE_RIGHT') return { dx: 1, dy: 0 };
        return null;
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.defaultPrevented) return;

        const code = e.code || e.key;
        const action = findActionByCode(code, keybinds);
        if (!action) return;

        // Only prevent defaults for actions we actually handle on this screen.
        // (TOGGLE_SCROLL is used in EncounterScreen; let it pass through here.)
        if (action === 'TOGGLE_SCROLL') return;

        e.preventDefault();

        const dir = actionToDir(action);
        if (dir) {
          // web: repeat 키다운을 그대로 받아 1회당 1타일만 이동시킨다
          // (내부 타이머 체인 제거로 2타일 점프 체감 방지)
          heldDirRef.current = dir;
          requestStep(dir.dx, dir.dy);
          return;
        }

        if (action === 'TALK_PLAYER_FIRST') {
          if (e.repeat) return;
          if (isTransitioning) return;
          // 포탈 위에 서 있으면 포탈 전환 (건물 진입)
          if (portalHere) {
            transitionViaPortal(portalHere);
            return;
          }
          if (!canTalkNpc) return;
          startEncounterTransition('player');
          return;
        }

        if (action === 'TALK_NPC_FIRST') {
          if (e.repeat) return;
          if (isTransitioning) return;
          // 포탈 위에 서 있으면 포탈 전환 (건물 진입)
          if (portalHere) {
            transitionViaPortal(portalHere);
            return;
          }
          if (!canTalkNpc) return;
          startEncounterTransition('npc');
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        const code = e.code || e.key;
        const action = findActionByCode(code, keybinds);
        if (!action) return;
        const dir = actionToDir(action);
        if (!dir) return;
        const held = heldDirRef.current;
        if (held && held.dx === dir.dx && held.dy === dir.dy) {
          heldDirRef.current = null;
          queuedDirRef.current = null;
        }
      };

      window.addEventListener('keydown', onKeyDown, { passive: false });
      window.addEventListener('keyup', onKeyUp, { passive: false });
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
      };
    }, [canTalkNpc, capturing, isBattleTransitioning, isTransitioning, keybinds, keybindsOpen, navigation, portalHere, requestStep, startEncounterTransition, transitionViaPortal])
  );

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.muted}>Loading...</Text>
      </View>
    );
  }

  if (error || !bundle || !map) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Failed to load</Text>
        <Text style={styles.muted}>{error ?? 'Unknown error'}</Text>
        <Pressable style={styles.btn} onPress={() => void resetDefault()}>
          <Text style={styles.btnText}>Reset Default Content</Text>
        </Pressable>
      </View>
    );
  }

  const screenWidth = windowDims.width;
  const screenHeight = windowDims.height;
  const isLandscape = screenWidth > screenHeight;

  // Landscape: keep a stable side panel width.
  const controlsLandscapeW = Math.min(520, Math.max(280, Math.round(screenWidth * 0.34)));

  // Render sizing:
  // Target: always fit a 14x10 viewport in the available map area.
  // NOTE: Keep calculations hook-free here because we early-return during loading.
  // Render one-tile margin around the visible viewport so scrolling a tile
  // does not reveal "newly generated edge" artifacts mid-step.
  const RENDER_MARGIN_TILES = 1;
  const RENDER_TILES_W = VIEW_TILES_W + RENDER_MARGIN_TILES * 2;
  const RENDER_TILES_H = VIEW_TILES_H + RENDER_MARGIN_TILES * 2;

  // Use measured map-area size. Subtract the GB frame border so tiles don't get clipped.
  const frameW = Math.max(1, Math.floor((mapAreaSize.width || screenWidth) - 4));
  const frameH = Math.max(1, Math.floor((mapAreaSize.height || screenHeight) - 4));

  // Base pixel art unit is 32x32.
  // For crispness + performance, prefer a small set of discrete tile sizes
  // instead of arbitrary values like 29px.
  const maxFitTilePx = Math.max(1, Math.floor(Math.min(frameW / VIEW_TILES_W, frameH / VIEW_TILES_H)));
  const TILE_PX = (() => {
    const candidates = [96, 64, 48, 32, 24, 16, 12, 8];
    return candidates.find((v) => v <= maxFitTilePx) ?? maxFitTilePx;
  })();

  // 맵 화면을 더 가득 차게 보이도록 추가 줌 적용
  // (요청: 빈 공간 감소 + 맵 확대)
  const MAP_ZOOM = Platform.OS === 'web' ? (isLandscape ? 1.12 : 1.22) : 1.1;
  const CELL_PX = Math.max(1, Math.round(TILE_PX * MAP_ZOOM));

  const visibleW = VIEW_TILES_W * CELL_PX;
  const visibleH = VIEW_TILES_H * CELL_PX;
  const renderW = RENDER_TILES_W * CELL_PX;
  const renderH = RENDER_TILES_H * CELL_PX;

  // If the grid doesn't fit, TILE_PX should have been reduced above.

  const snapPx = (v: number) => Math.round(v);

  const camFollow = isMovingUi ? cameraAnchorRef.current : player;
  const camera = computeCamera(camFollow);
  const cameraBaseX = camera.x;
  const cameraBaseY = camera.y;
  const cellSizePx = CELL_PX;
  tileSizePxRef.current = cellSizePx;
  const cameraRenderX = Math.max(0, cameraBaseX - RENDER_MARGIN_TILES);
  const cameraRenderY = Math.max(0, cameraBaseY - RENDER_MARGIN_TILES);
  const renderInsetX = (cameraBaseX - cameraRenderX + VIEW_HALF_TILE_OFFSET_X) * cellSizePx;
  const renderInsetY = (cameraBaseY - cameraRenderY + VIEW_HALF_TILE_OFFSET_Y) * cellSizePx;

  const translateX = snapPx((frameW - visibleW) / 2);
  const translateY = snapPx((frameH - visibleH) / 2);

  const exitTranslateX = battle.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 140],
  });
  const exitTranslateY = battle.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 260],
  });
  const exitRotate = battle.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '12deg'],
  });
  const exitScale = battle.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });
  const exitOpacity = battle.interpolate({
    inputRange: [0, 0.85, 1],
    outputRange: [1, 0.85, 0],
  });
  const exitOverlayOpacity = battle.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.25],
  });

  const portalLabel = portalHere;
  const portalLabelVx = portalLabel ? portalLabel.fromX - camera.x - VIEW_HALF_TILE_OFFSET_X : 0;
  const portalLabelVy = portalLabel ? portalLabel.fromY - camera.y - VIEW_HALF_TILE_OFFSET_Y : 0;
  const portalLabelInView =
    !!portalLabel &&
    portalLabelVx >= 0 &&
    portalLabelVy >= 0 &&
    portalLabelVx < VIEW_TILES_W &&
    portalLabelVy < VIEW_TILES_H;

  const portalBubblePadding = 8;
  const portalBubbleMaxW = Math.max(80, Math.min(260, Math.floor(visibleW - portalBubblePadding * 2)));
  const portalBubbleCenterX = portalLabel ? (portalLabelVx + 0.5) * cellSizePx : 0;
  const portalBubbleApproxH = 30;
  const portalBubbleGapAbovePortal = 14;
  const portalBubbleGapBelowPortal = 10;
  // Fallback estimate if measurement doesn't fire (common on some RNW setups)
  const estimatedTextW = Math.min(portalBubbleMaxW, Math.ceil(portalLabelText.length * 9));
  const portalBubbleWForClamp =
    portalTextMeasuredW != null
      ? Math.min(portalBubbleMaxW, Math.max(60, Math.ceil(portalTextMeasuredW) + 22))
      : Math.min(portalBubbleMaxW, Math.max(60, estimatedTextW + 22));
  const portalBubbleLeft = portalLabel
    ? Math.max(
        portalBubblePadding,
        Math.min(visibleW - portalBubbleWForClamp - portalBubblePadding, portalBubbleCenterX - portalBubbleWForClamp / 2)
      )
    : 0;
  const portalBubbleAnchorY = portalLabel ? (portalLabelVy + 0.5) * cellSizePx : 0;

  const portalBubbleTopMin = portalBubblePadding;
  const portalBubbleTopMax = visibleH - portalBubbleApproxH - portalBubblePadding;
  const clampTop = (t: number) => Math.max(portalBubbleTopMin, Math.min(portalBubbleTopMax, t));

  // Default: above the portal.
  const portalBubbleTopAbove = clampTop(portalBubbleAnchorY - portalBubbleApproxH - portalBubbleGapAbovePortal);
  const portalBubbleTopBelow = clampTop(portalBubbleAnchorY + portalBubbleGapBelowPortal);

  // If the portal is below the player (common for "enter" portals), placing the label above
  // would cover the player standing just above it. In that case, prefer showing the label below.
  const shouldPreferBelow =
    !!portalLabel &&
    (player.y < portalLabel.fromY || portalLabelVy <= 1);

  const portalBubbleTop = portalLabel ? (shouldPreferBelow ? portalBubbleTopBelow : portalBubbleTopAbove) : 0;

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          { flex: 1 },
          isBattleTransitioning && {
            opacity: exitOpacity,
            transform: [
              { translateX: exitTranslateX },
              { translateY: exitTranslateY },
              { rotate: exitRotate },
              { scale: exitScale },
            ],
          },
        ]}
      >
        <View style={[styles.mainLayout, isLandscape ? styles.mainLayoutLandscape : styles.mainLayoutPortrait]}>
          {/* Fixed-ratio game screen */}
          <View style={styles.gameScreen}>
            <View style={styles.gameHeader}>
              <Text style={styles.title}>{scene?.name ?? map.name}</Text>
            </View>

            <View
              style={styles.mapArea}
              onLayout={(e: LayoutChangeEvent) => {
                const { width, height } = e.nativeEvent.layout;
                const w = Math.floor(width);
                const h = Math.floor(height);
                setMapAreaSize((prev) =>
                  prev.width === w && prev.height === h ? prev : { width: w, height: h }
                );
              }}
            >
              <View style={[styles.gbFrame, { width: '100%', height: '100%' }]}>
                <View
                  style={[
                    styles.grid,
                    {
                      width: visibleW,
                      height: visibleH,
                      transform: [{ translateX }, { translateY }],
                    },
                  ]}
                >
                  <View
                    style={{
                      width: renderW,
                      height: renderH,
                      // NOTE: background scroll animation is applied inside.
                      transform: [{ translateX: 0 }, { translateY: 0 }],
                    }}
                  >

                    <Animated.View
                      style={{
                        width: renderW,
                        height: renderH,
                        transform: [
                          { translateX: -renderInsetX },
                          { translateY: -renderInsetY },
                          Platform.OS === 'web'
                            ? { translateX: webStepOffsetPx.x }
                            : {
                                translateX: stepAnim.x.interpolate({
                                  inputRange: [-1, 0, 1],
                                  outputRange: [-cellSizePx, 0, cellSizePx],
                                }),
                              },
                          Platform.OS === 'web'
                            ? { translateY: webStepOffsetPx.y }
                            : {
                                translateY: stepAnim.y.interpolate({
                                  inputRange: [-1, 0, 1],
                                  outputRange: [-cellSizePx, 0, cellSizePx],
                                }),
                              },
                        ],
                      }}
                    >
            <SkiaTileMapView
              map={map}
              camera={{ x: cameraRenderX, y: cameraRenderY }}
              viewTilesW={RENDER_TILES_W}
              viewTilesH={RENDER_TILES_H}
              tileSizePx={cellSizePx}
              npcByPos={npcByPos as any}
              portalByPos={portalByPos as any}
              player={undefined}
            />

            {/* Lightweight overlay sprites for portals + NPCs (web only). */}
            {Platform.OS === 'web' && (
              <View
                pointerEvents="none"
                style={{ position: 'absolute', left: 0, top: 0, width: renderW, height: renderH }}
              >
                {portals.map((p) => {
                  const vx = p.fromX - cameraRenderX;
                  const vy = p.fromY - cameraRenderY;
                  if (vx < 0 || vy < 0 || vx >= RENDER_TILES_W || vy >= RENDER_TILES_H) return null;
                  return (
                    <View
                      key={p.id}
                      style={{
                        position: 'absolute',
                        left: vx * cellSizePx,
                        top: vy * cellSizePx,
                        width: cellSizePx,
                        height: cellSizePx,
                      }}
                    >
                      <PortalSprite kind={portalKind(p) ?? 'VORTEX'} />
                    </View>
                  );
                })}

                {npcs.map((n) => {
                  const vx = n.x - cameraRenderX;
                  const vy = n.y - cameraRenderY;
                  if (vx < 0 || vy < 0 || vx >= RENDER_TILES_W || vy >= RENDER_TILES_H) return null;
                  const src = n.spriteUri ? resolveBundledImageSource(n.spriteUri) : null;
                  return (
                    <View
                      key={n.id}
                      style={{
                        position: 'absolute',
                        left: vx * cellSizePx,
                        top: vy * cellSizePx,
                        width: cellSizePx,
                        height: cellSizePx,
                      }}
                    >
                      {src ? (
                        <View style={styles.npcSprite}>
                          <PixelImage source={src} width={cellSizePx} height={cellSizePx} />
                        </View>
                      ) : (
                        <NpcSprite npc={n} dir={'DOWN'} phase={0} />
                      )}
                    </View>
                  );
                })}
              </View>
            )}

                    </Animated.View>

                    {/* Portal label overlay (fixed to viewport, NOT inside scrolling Animated.View) */}
                    {portalLabel && portalLabelInView && (
                      <View
                        pointerEvents="none"
                        style={[
                          styles.portalLabelLayer,
                          {
                            width: visibleW,
                            height: visibleH,
                          },
                        ]}
                      >
                        {/* Hidden measurer (web-safe): measures intrinsic text width */}
                        <View style={styles.portalLabelMeasure}>
                          <Text
                            style={styles.portalLabelText}
                            numberOfLines={1}
                            onLayout={(e) => {
                              const w = e.nativeEvent.layout.width;
                              if (!w) return;
                              setPortalTextMeasuredW((prev) => (prev && Math.abs(prev - w) < 1 ? prev : w));
                            }}
                          >
                            {portalLabelText}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.portalLabelBubble,
                            {
                              left: portalBubbleLeft,
                              top: portalBubbleTop,
                              width: portalBubbleWForClamp,
                            },
                          ]}
                        >
                          <Text
                            style={styles.portalLabelText}
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            onTextLayout={(e) => {
                              const w = e.nativeEvent.lines?.[0]?.width;
                              if (!w) return;
                              setPortalTextMeasuredW((prev) => (prev && Math.abs(prev - w) < 1 ? prev : w));
                            }}
                          >
                            {portalLabelText}
                          </Text>
                        </View>
                      </View>
                    )}

                    {/* Player sprite overlay (fixed to viewport center) */}
                    <View
                      pointerEvents="none"
                      style={{ position: 'absolute', left: 0, top: 0, width: visibleW, height: visibleH }}
                    >
                      {(() => {
                        const spriteSizePx = getPlayerSpriteSize(cellSizePx);
                        const spriteLeft = snapPx((player.x - camera.x - VIEW_HALF_TILE_OFFSET_X) * cellSizePx);
                        const spriteTop = snapPx(
                          (player.y - camera.y - VIEW_HALF_TILE_OFFSET_Y + 1) * cellSizePx - spriteSizePx
                        );
                        return (
                      <Animated.View
                        style={{
                          position: 'absolute',
                          left: spriteLeft,
                          top: spriteTop,
                          width: cellSizePx,
                          height: spriteSizePx,
                          transform: [
                            Platform.OS === 'web'
                              ? { translateX: webPlayerOffsetPx.x }
                              : {
                                  translateX: playerAnim.x.interpolate({
                                    inputRange: [-1, 0, 1],
                                    outputRange: [-cellSizePx, 0, cellSizePx],
                                  }),
                                },
                            Platform.OS === 'web'
                              ? { translateY: webPlayerOffsetPx.y }
                              : {
                                  translateY: playerAnim.y.interpolate({
                                    inputRange: [-1, 0, 1],
                                    outputRange: [-cellSizePx, 0, cellSizePx],
                                  }),
                                },
                          ],
                        }}
                      >
                        <PlayerSprite
                          dir={playerDir}
                          phase={playerWalkPhase}
                          size={cellSizePx}
                          pixels={playerCharacterPixels}
                          palette={playerCharacterPalette}
                        />
                      </Animated.View>
                        );
                      })()}
                    </View>
                </View>
              </View>
            </View>

            </View>

            {/* 미니맵 (우상단 코너 + 클릭시 전체지도) */}
            {map && (
              <MiniMap
                tiles={map.tiles}
                mapWidth={map.width}
                mapHeight={map.height}
                playerX={player.x}
                playerY={player.y}
                npcs={npcs.map(n => ({ x: n.x, y: n.y, name: n.name }))}
                portals={portals.map(p => ({ fromX: p.fromX, fromY: p.fromY, label: p.label }))}
              />
            )}

            <View style={styles.gameInfo}>
              <Text style={styles.muted}>NPC: {canTalkNpc?.name ?? '없음'}</Text>
              <Text style={styles.muted}>
                위치: ({player.x}, {player.y})
              </Text>
              <Text style={styles.muted}>
                맵: {map ? `${map.width}×${map.height}` : '-'} (총 {map ? (map.width * map.height).toLocaleString() : '-'}타일)
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <DotArtView
                  pixels={playerCharacterPixels}
                  size={PLAYER_CHARACTER_SIZE}
                  pixelSize={2}
                  colors={playerCharacterPalette}
                  backgroundColor="transparent"
                />
                <Text style={styles.muted}>플레이어(미리보기) 32×32</Text>
              </View>
              <Text style={styles.muted}>
                타일: {Math.round(cellSizePx)}px · 캐릭터: {FRAME}x{FRAME} (픽셀 {(cellSizePx / FRAME).toFixed(2)}배)
              </Text>
              {portalHere && <Text style={styles.portalHint}>포탈: {portalHere.label}</Text>}
              <Text style={styles.muted}>
                포탈(현재 씬): {portals.length}개 · 전체 월드: {bundle?.portals?.length ?? 0}개
              </Text>
            </View>
          </View>

          {/* Controls panel (like Pokemon buttons) */}
          <SafeAreaView
            style={[
              styles.controlsPanel,
              isLandscape ? { width: controlsLandscapeW } : null,
            ]}
            edges={['bottom']}
          >
        <View style={styles.controlsRow}>
          {/* Keyboard-style arrow keys (inverted T) */}
          <View style={styles.dpadContainer}>
            <Pressable
              style={[styles.dpadBtn, Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null]}
              onPressIn={() => holdDirStart(0, -1)}
              onPressOut={() => holdDirEnd(0, -1)}
            >
              <PixelArrow dir="UP" />
            </Pressable>
            <View style={styles.dpadBottomRow}>
              <Pressable
                style={[
                  styles.dpadBtn,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null,
                ]}
                onPressIn={() => holdDirStart(-1, 0)}
                onPressOut={() => holdDirEnd(-1, 0)}
              >
                <PixelArrow dir="LEFT" />
              </Pressable>
              <Pressable
                style={[
                  styles.dpadBtn,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null,
                ]}
                onPressIn={() => holdDirStart(0, 1)}
                onPressOut={() => holdDirEnd(0, 1)}
              >
                <PixelArrow dir="DOWN" />
              </Pressable>
              <Pressable
                style={[
                  styles.dpadBtn,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null,
                ]}
                onPressIn={() => holdDirStart(1, 0)}
                onPressOut={() => holdDirEnd(1, 0)}
              >
                <PixelArrow dir="RIGHT" />
              </Pressable>
            </View>
          </View>

          {/* Action buttons */}
          <View style={styles.actionButtons}>
            <View style={{ flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <Pressable
                style={[styles.btnTalk, !canTalkNpc && styles.btnDisabled]}
                disabled={!canTalkNpc}
                onPress={() => startEncounterTransition('player')}
              >
                <Text style={styles.btnText}>먼저 말걸기</Text>
                <Text style={styles.keyHintInside}>Space</Text>
              </Pressable>
              <Pressable
                style={[styles.btnTalkGhost, !canTalkNpc && styles.btnDisabled]}
                disabled={!canTalkNpc}
                onPress={() => startEncounterTransition('npc')}
              >
                <Text style={styles.btnText}>NPC 먼저</Text>
                <Text style={styles.keyHintInside}>`</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.topButtonRow}>
          <Pressable style={styles.btn} onPress={() => navigation.navigate('Editor')}>
            <Text style={styles.btnText}>편집 모드</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('Art')}>
            <Text style={styles.btnText}>아트</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('CharacterCreator')}>
            <Text style={styles.btnText}>캐릭터</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void resetDefault()}>
            <Text style={styles.btnText}>초기화</Text>
          </Pressable>
          {Platform.OS === 'web' && (
            <Pressable
              style={styles.btnSecondary}
              onPress={() => {
                setKeybindsOpen((v) => !v);
                setCapturing(null);
              }}
            >
              <Text style={styles.btnText}>키 설정</Text>
            </Pressable>
          )}
        </View>

          </SafeAreaView>
        </View>
      </Animated.View>

      <Animated.View style={[styles.fadeOverlay, { opacity: fade, pointerEvents: 'none' }]} />

      {/* Exit fade overlay (helps hide the cut to the next screen) */}
      {isBattleTransitioning && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: '#000000',
              opacity: exitOverlayOpacity,
            },
          ]}
        />
      )}

      {/* Full-screen Keybinds overlay (web) */}
      {Platform.OS === 'web' && keybindsOpen && (
        <View style={styles.keybindOverlay}>
          <SafeAreaView style={styles.keybindOverlaySafe} edges={['bottom', 'top']}>
            <View style={styles.keybindOverlayCard}>
              <View style={styles.keybindHeader}>
                <Text style={styles.keybindTitle}>Keyboard Shortcuts</Text>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  <Pressable
                    style={styles.btnSecondary}
                    onPress={() => {
                      void resetKeybinds().then((next) => setKeybinds(next));
                      setCapturing(null);
                    }}
                  >
                    <Text style={styles.btnText}>Reset</Text>
                  </Pressable>
                  <Pressable
                    style={styles.btnSecondary}
                    onPress={() => {
                      setCapturing(null);
                      setKeybindsOpen(false);
                    }}
                  >
                    <Text style={styles.btnText}>Back</Text>
                  </Pressable>
                </View>
              </View>

              {capturing ? (
                <Text style={styles.keybindHint}>
                  Setting {actionLabel(capturing!)}… press a key (Esc to cancel)
                </Text>
              ) : (
                <Text style={styles.keybindHint}>
                  Click “Set” then press a key. (Esc to close)
                </Text>
              )}

              <ScrollView
                style={styles.keybindList}
                contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
                showsVerticalScrollIndicator
              >
                {ACTIONS.map((a) => (
                  <View key={a} style={styles.keybindRow}>
                    <Text style={styles.keybindAction}>{actionLabel(a)}</Text>
                    <Text style={styles.keybindValue}>{codeLabel(keybinds[a])}</Text>
                    <Pressable
                      style={[styles.btnSecondary, capturing && styles.btnDisabled]}
                      disabled={!!capturing}
                      onPress={() => setCapturing(a)}
                    >
                      <Text style={styles.btnText}>Set</Text>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </View>
          </SafeAreaView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  mainLayout: { flex: 1 },
  mainLayoutPortrait: { flexDirection: 'column' },
  mainLayoutLandscape: { flexDirection: 'row' },
  gameScreen: {
    flex: 1,
    backgroundColor: '#0B1020',
    overflow: 'hidden',
    borderBottomWidth: 3,
    borderBottomColor: '#1B2A55',
  },
  vortex: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 720,
    height: 720,
    marginLeft: -360,
    marginTop: -360,
    borderRadius: 360,
    borderWidth: 8,
    borderColor: '#D6E2FF',
    backgroundColor: 'transparent',
  },
  gameHeader: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#223055',
  },
  mapArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
  },
  gameInfo: {
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#223055',
    gap: 4,
  },
  controlsPanel: {
    backgroundColor: '#000000',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 10,
    flexShrink: 0,
  },
  topButtonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  title: { color: 'white', fontSize: 16, fontWeight: '700' },
  muted: { color: '#B7C0D8', fontSize: 12 },
  hint: { color: '#98A4C6', marginTop: 4, fontSize: 11 },
  keyHint: { color: '#98A4C6', fontSize: 10, marginTop: -6, marginBottom: 2 },
  keyHintInside: { color: '#D6DCFF', fontSize: 10, marginTop: 2 },
  portalHint: { color: '#D6B4FF', fontSize: 12, fontWeight: '800' },

  portalLabelLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 50,
  },
  portalLabelMeasure: {
    position: 'absolute',
    left: -10000,
    top: -10000,
    opacity: 0,
  },
  portalLabelBubble: {
    position: 'absolute',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(8, 12, 24, 0.92)',
    borderWidth: 1,
    borderColor: '#6A5AD6',
    alignItems: 'center',
  },
  portalLabelText: {
    color: '#F2E9FF',
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'center',
  },

  controlsRow: { flexDirection: 'row', gap: 20, alignItems: 'center', justifyContent: 'space-around' },
  actionButtons: {
    gap: 8,
    alignItems: 'center',
    paddingLeft: 0,
    flex: 1,
  },
  bottomSpacer: {
    height: 30,
  },

  grid: { position: 'relative', overflow: 'hidden' },
  gbFrame: {
    overflow: 'hidden',
    backgroundColor: '#0B1020',
    borderWidth: 2,
    borderColor: '#223055',
    borderRadius: 8,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  tile: {
    backgroundColor: '#0B1A33',
    // Allow sprites to extend into the tile above (Octopath-style tall characters).
    overflow: 'visible',
  },
  wallTile: { backgroundColor: '#162345' },
  portalTile: { backgroundColor: '#2B1A4A' },
  npcTile: {
    borderColor: '#FFD34A',
    borderWidth: 2,
  },

  portalSpriteRoot: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Vortex portal
  portalVortexGlow: {
    position: 'absolute',
    width: '96%',
    height: '96%',
    borderRadius: 999,
    backgroundColor: 'rgba(110, 240, 255, 0.16)',
  },
  portalVortexOrbit: {
    position: 'absolute',
    width: '86%',
    height: '86%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalVortexDotA: {
    position: 'absolute',
    top: '6%',
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(220,255,255,0.95)',
    shadowColor: 'rgba(110,240,255,1)',
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  portalVortexDotB: {
    position: 'absolute',
    bottom: '8%',
    width: 4,
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(160,245,255,0.9)',
    shadowColor: 'rgba(80,220,255,1)',
    shadowOpacity: 0.8,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 0 },
  },
  portalVortexOuter: {
    width: '82%',
    height: '82%',
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(80,220,255,0.9)',
    backgroundColor: 'rgba(30,130,200,0.18)',
  },
  portalVortexInner: {
    position: 'absolute',
    width: '62%',
    height: '62%',
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(160,245,255,0.9)',
    backgroundColor: 'rgba(30,130,200,0.12)',
    transform: [{ rotate: '18deg' }],
  },
  portalVortexCore: {
    position: 'absolute',
    width: '18%',
    height: '18%',
    borderRadius: 999,
    backgroundColor: 'rgba(210,255,255,0.9)',
  },

  // Normal door portal
  portalDoorFrame: {
    width: '54%',
    height: '78%',
    borderRadius: 4,
    backgroundColor: '#C9A96A',
    borderWidth: 1,
    borderColor: 'rgba(16,26,53,0.7)',
  },
  portalDoor: {
    position: 'absolute',
    width: '44%',
    height: '68%',
    borderRadius: 3,
    backgroundColor: '#7B5A2E',
  },
  portalDoorKnob: {
    position: 'absolute',
    right: '30%',
    top: '52%',
    width: 4,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#E9D7B2',
  },

  // Shop door portal (awning + door)
  portalShopFrame: {
    width: '64%',
    height: '82%',
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  portalShopAwning: {
    position: 'absolute',
    top: '12%',
    width: '66%',
    height: '18%',
    borderRadius: 4,
    backgroundColor: '#FF5A5A',
  },
  portalShopAwningStripe: {
    position: 'absolute',
    top: '12%',
    width: '66%',
    height: '18%',
    borderRadius: 4,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  portalShopDoor: {
    position: 'absolute',
    bottom: '14%',
    width: '44%',
    height: '46%',
    borderRadius: 4,
    backgroundColor: '#1A2B57',
    borderWidth: 1,
    borderColor: 'rgba(16,26,53,0.7)',
  },
  portalShopHandle: {
    position: 'absolute',
    right: '33%',
    bottom: '34%',
    width: 4,
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.7)',
  },

  playerTile: {
    borderColor: '#4C6FFF',
    borderWidth: 2,
  },

  playerSprite: { ...StyleSheet.absoluteFillObject },

  playerSpriteRoot: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    // Crop horizontally to the tile width while allowing extra height.
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  playerSpriteImage: {
    ...(Platform.OS === 'web' ? ({ imageRendering: 'pixelated' } as any) : null),
  },
  playerShadow: {
    position: 'absolute',
    left: '22%',
    right: '22%',
    bottom: '10%',
    height: '18%',
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  playerBody: {
    position: 'absolute',
    left: '26%',
    right: '26%',
    top: '50%',
    bottom: '16%',
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#101010',
  },
  playerPants: {
    position: 'absolute',
    left: '26%',
    right: '26%',
    top: '66%',
    bottom: '16%',
    borderRadius: 3,
    backgroundColor: '#1B1B1B',
    borderWidth: 2,
    borderColor: '#101010',
  },
  playerTie: {
    position: 'absolute',
    top: '56%',
    left: '48%',
    width: '6%',
    height: '18%',
    borderRadius: 2,
    backgroundColor: '#C62828',
  },
  playerTieKnot: {
    position: 'absolute',
    top: '54%',
    left: '46.5%',
    width: '9%',
    height: '6%',
    borderRadius: 2,
    backgroundColor: '#B71C1C',
  },
  playerLegLeft: {
    position: 'absolute',
    left: '30%',
    width: '16%',
    bottom: '6%',
    height: '18%',
    borderRadius: 2,
    backgroundColor: '#0F0F0F',
    borderWidth: 2,
    borderColor: '#101010',
  },
  playerLegLeftA: {
    transform: [{ translateX: -1 }, { translateY: 0 }],
  },
  playerLegLeftB: {
    transform: [{ translateX: 1 }, { translateY: 1 }],
  },
  playerLegRight: {
    position: 'absolute',
    right: '30%',
    width: '16%',
    bottom: '6%',
    height: '18%',
    borderRadius: 2,
    backgroundColor: '#0F0F0F',
    borderWidth: 2,
    borderColor: '#101010',
  },
  playerLegRightA: {
    transform: [{ translateX: 1 }, { translateY: 0 }],
  },
  playerLegRightB: {
    transform: [{ translateX: -1 }, { translateY: 1 }],
  },
  playerLegUp: {
    opacity: 0.95,
  },
  playerHead: {
    position: 'absolute',
    left: '24%',
    right: '24%',
    top: '10%',
    height: '46%',
    borderRadius: 999,
    backgroundColor: '#F4B17E',
    borderWidth: 2,
    borderColor: '#101010',
  },
  playerHair: {
    position: 'absolute',
    left: '26%',
    right: '26%',
    top: '10%',
    height: '12%',
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: '#0F0F0F',
  },
  playerEyeLeft: {
    position: 'absolute',
    left: '40%',
    top: '32%',
    width: '8%',
    height: '12%',
    borderRadius: 2,
    backgroundColor: '#0F0F0F',
  },
  playerEyeLeftSide: {
    left: '42%',
  },
  playerEyeRight: {
    position: 'absolute',
    right: '40%',
    top: '32%',
    width: '8%',
    height: '12%',
    borderRadius: 2,
    backgroundColor: '#0F0F0F',
  },
  playerEyeRightSide: {
    right: '42%',
  },

  npcSprite: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.95,
    ...(Platform.OS === 'web' ? ({ imageRendering: 'pixelated' } as any) : null),
  },

  npcSpriteRoot: {
    ...StyleSheet.absoluteFillObject,
  },
  npcShadow: {
    position: 'absolute',
    left: '20%',
    right: '20%',
    bottom: '10%',
    height: '18%',
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  npcBody: {
    position: 'absolute',
    left: '24%',
    right: '24%',
    top: '48%',
    bottom: '16%',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#101A35',
  },
  npcBodyClerk: {
    backgroundColor: '#1A2B57',
  },
  npcBodyNeutral: {
    backgroundColor: '#2B3B55',
  },
  npcApron: {
    position: 'absolute',
    left: '28%',
    right: '28%',
    top: '56%',
    bottom: '20%',
    borderRadius: 4,
    backgroundColor: '#E44B4B',
    opacity: 0.95,
  },
  npcApronStripe: {
    position: 'absolute',
    left: '28%',
    right: '28%',
    top: '64%',
    height: '8%',
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  npcLegLeft: {
    position: 'absolute',
    left: '30%',
    width: '16%',
    bottom: '6%',
    height: '18%',
    borderRadius: 3,
    backgroundColor: '#1B1B1B',
  },
  npcLegLeftA: {
    transform: [{ translateX: -1 }, { translateY: 0 }],
  },
  npcLegLeftB: {
    transform: [{ translateX: 1 }, { translateY: 1 }],
  },
  npcLegRight: {
    position: 'absolute',
    right: '30%',
    width: '16%',
    bottom: '6%',
    height: '18%',
    borderRadius: 3,
    backgroundColor: '#1B1B1B',
  },
  npcLegRightA: {
    transform: [{ translateX: 1 }, { translateY: 0 }],
  },
  npcLegRightB: {
    transform: [{ translateX: -1 }, { translateY: 1 }],
  },
  npcLegUp: {
    opacity: 0.95,
  },
  npcHead: {
    position: 'absolute',
    left: '30%',
    right: '30%',
    top: '16%',
    height: '36%',
    borderRadius: 999,
    backgroundColor: '#F2C7A2',
    borderWidth: 1,
    borderColor: '#101A35',
  },
  npcHair: {
    position: 'absolute',
    left: '30%',
    right: '30%',
    top: '16%',
    height: '18%',
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    backgroundColor: '#3B2A1A',
  },
  npcHat: {
    backgroundColor: '#F5F7FF',
    borderWidth: 1,
    borderColor: 'rgba(16,26,53,0.45)',
  },
  npcEyeLeft: {
    position: 'absolute',
    left: '41%',
    top: '32%',
    width: '7%',
    height: '7%',
    borderRadius: 999,
    backgroundColor: '#101A35',
    opacity: 0.9,
  },
  npcEyeRight: {
    position: 'absolute',
    right: '41%',
    top: '32%',
    width: '7%',
    height: '7%',
    borderRadius: 999,
    backgroundColor: '#101A35',
    opacity: 0.9,
  },

  dpadContainer: { alignItems: 'center', gap: 4 },
  dpadBottomRow: { flexDirection: 'row', gap: 4 },

  btn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#13224A',
  },
  btnSecondary: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#101A35',
  },
  btnTalk: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 22,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
    minWidth: 110,
  },
  btnTalkGhost: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
    minWidth: 110,
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: 'white', fontWeight: '700' },

  dpadBtn: {
    width: 52,
    height: 52,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#15244C',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },

  fadeOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },

  keybindOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.72)',
    padding: 16,
  },
  keybindOverlaySafe: {
    flex: 1,
  },
  keybindOverlayCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  keybindHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  keybindTitle: { color: 'white', fontWeight: '800' },
  keybindHint: { color: '#B7C0D8', fontSize: 12 },
  keybindList: {
    flex: 1,
    minHeight: 0,
  },
  keybindRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  keybindAction: { width: 64, color: '#7FA0FF', fontWeight: '800' },
  keybindValue: { flex: 1, color: 'white', fontWeight: '800' },
});
