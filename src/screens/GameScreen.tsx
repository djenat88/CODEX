import type { NativeStackScreenProps } from '@react-navigation/native-stack';  
import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Dimensions, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { DEFAULT_ENCOUNTER_ID, DEFAULT_SCENE_ID } from '../data/defaultContent';

type Props = NativeStackScreenProps<RootStackParamList, 'Game'>;

type Pos = { x: number; y: number };

const PLAYER_SPRITE = require('../../assets/player.png');

export function GameScreen({ navigation }: Props) {
  const { bundle, isLoading, error, resetDefault } = useUgcLibrary();
  const [player, setPlayer] = useState<Pos>({ x: 4, y: 7 });
  const [sceneId, setSceneId] = useState<string>(DEFAULT_SCENE_ID);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;

  const scene = bundle?.scenes.find((s) => s.id === sceneId) ?? bundle?.scenes[0];
  const map = bundle?.maps.find((m) => m.id === scene?.mapId);
  const npcs = useMemo(
    () => (bundle?.npcs ?? []).filter((n) => n.sceneId === (scene?.id ?? '')),
    [bundle, scene?.id]
  );
  const portals = useMemo(
    () => (bundle?.portals ?? []).filter((p) => p.fromSceneId === (scene?.id ?? '')),
    [bundle, scene?.id]
  );

  const canTalkNpc = useMemo(() => {
    for (const npc of npcs) {
      const dx = Math.abs(player.x - npc.x);
      const dy = Math.abs(player.y - npc.y);
      const adjacent = dx + dy === 1 || (dx === 0 && dy === 0);
      if (adjacent) return npc;
    }
    return null;
  }, [npcs, player.x, player.y]);

  const portalHere = useMemo(() => {
    return portals.find((p) => p.fromX === player.x && p.fromY === player.y) ?? null;
  }, [player.x, player.y, portals]);

  const transitionTo = async (to: { sceneId: string; x: number; y: number }) => {
    if (isTransitioning) return;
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
    setPlayer({ x: to.x, y: to.y });

    await new Promise<void>((resolve) =>
      Animated.timing(fade, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }).start(() => resolve())
    );
    setIsTransitioning(false);
  };

  const move = (dx: number, dy: number) => {
    if (!map || isTransitioning) return;
    const width = map.width;
    const height = map.height;

    const nextX = Math.max(0, Math.min(width - 1, player.x + dx));
    const nextY = Math.max(0, Math.min(height - 1, player.y + dy));
    const nextIdx = nextY * width + nextX;
    const tile = map.tiles[nextIdx] ?? 0;
    if (tile === 1) return; // wall

    setPlayer({ x: nextX, y: nextY });

    const portal = portals.find((p) => p.fromX === nextX && p.fromY === nextY);
    if (portal) {
      void transitionTo({ sceneId: portal.toSceneId, x: portal.toX, y: portal.toY });
    }
  };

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

  const encounterId = canTalkNpc?.encounterId ?? DEFAULT_ENCOUNTER_ID;

  const screenWidth = Dimensions.get('window').width;
  // Fixed 3:4 aspect ratio game screen (like Pokemon)
  const gameScreenWidth = screenWidth;
  const gameScreenHeight = screenWidth * (4 / 3);

  return (
    <View style={styles.container}>
      {/* Fixed-ratio game screen */}
      <View style={[styles.gameScreen, { width: gameScreenWidth, height: gameScreenHeight }]}>
        <View style={styles.gameHeader}>
          <Text style={styles.title}>{scene?.name ?? map.name}</Text>
        </View>

        <View style={styles.mapArea}>
          <View style={[styles.grid, { width: TILE * map.width }]}>
            {Array.from({ length: map.width * map.height }, (_, idx) => {
              const x = idx % map.width;
              const y = Math.floor(idx / map.width);
              const isPlayer = player.x === x && player.y === y;
              const isNpc = npcs.some((n) => n.x === x && n.y === y);
              const isWall = (map.tiles[idx] ?? 0) === 1;
              const isPortal = portals.some((p) => p.fromX === x && p.fromY === y);
              return (
                <View
                  key={idx}
                  style={[
                    styles.tile,
                    isWall && styles.wallTile,
                    isPortal && styles.portalTile,
                    isNpc && styles.npcTile,
                    isPlayer && styles.playerTile,
                  ]}
                >
                  {isPlayer && (
                    <Image
                      source={PLAYER_SPRITE}
                      style={styles.playerSprite}
                      resizeMode="cover"
                    />
                  )}
                </View>
              );
            })}
          </View>
        </View>

        <View style={styles.gameInfo}>
          <Text style={styles.muted}>NPC: {canTalkNpc?.name ?? 'None'}</Text>
          <Text style={styles.muted}>Pos: ({player.x}, {player.y})</Text>
          {portalHere && <Text style={styles.portalHint}>Portal: {portalHere.label}</Text>}
        </View>
      </View>

      {/* Controls panel (like Pokemon buttons) */}
      <SafeAreaView style={styles.controlsPanel} edges={['bottom']}>
        <View style={styles.topButtonRow}>
          <Pressable style={styles.btn} onPress={() => navigation.navigate('Editor')}>
            <Text style={styles.btnText}>Editor Mode</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void resetDefault()}>
            <Text style={styles.btnText}>Reset</Text>
          </Pressable>
        </View>

        <View style={styles.controlsRow}>
          {/* Keyboard-style arrow keys (inverted T) */}
          <View style={styles.dpadContainer}>
            <Pressable style={styles.dpadBtn} onPress={() => move(0, -1)}>
              <Text style={styles.btnText}>↑</Text>
            </Pressable>
            <View style={styles.dpadBottomRow}>
              <Pressable style={styles.dpadBtn} onPress={() => move(-1, 0)}>
                <Text style={styles.btnText}>←</Text>
              </Pressable>
              <Pressable style={styles.dpadBtn} onPress={() => move(0, 1)}>
                <Text style={styles.btnText}>↓</Text>
              </Pressable>
              <Pressable style={styles.dpadBtn} onPress={() => move(1, 0)}>
                <Text style={styles.btnText}>→</Text>
              </Pressable>
            </View>
          </View>

          {/* Action button */}
          <View style={styles.actionButtons}>
            <Pressable
              style={[styles.btnTalk, !canTalkNpc && styles.btnDisabled]}
              disabled={!canTalkNpc}
              onPress={() => navigation.navigate('Encounter', { encounterId })}
            >
              <Text style={styles.btnText}>Talk</Text>
            </Pressable>
            <Text style={styles.hint}>Hint: NPC 옆(또는 같은 칸)에서 Talk</Text>
          </View>
        </View>
        <View style={styles.bottomSpacer} />
      </SafeAreaView>

      <Animated.View style={[styles.fadeOverlay, { opacity: fade, pointerEvents: 'none' }]} />
    </View>
  );
}

const TILE = 26;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  gameScreen: {
    backgroundColor: '#0B1020',
    overflow: 'hidden',
    borderBottomWidth: 3,
    borderBottomColor: '#1B2A55',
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
    padding: 10,
  },
  gameInfo: {
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#223055',
    gap: 4,
  },
  controlsPanel: {
    flex: 1,
    backgroundColor: '#000000',
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 16,
  },
  topButtonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  title: { color: 'white', fontSize: 16, fontWeight: '700' },
  muted: { color: '#B7C0D8', fontSize: 12 },
  hint: { color: '#98A4C6', marginTop: 4, fontSize: 11 },
  portalHint: { color: '#D6B4FF', fontSize: 12, fontWeight: '800' },

  controlsRow: { flexDirection: 'row', gap: 20, alignItems: 'center', justifyContent: 'space-around' },
  actionButtons: {
    gap: 8,
    alignItems: 'center',
  },
  bottomSpacer: {
    height: 30,
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: {
    width: TILE,
    height: TILE,
    borderWidth: 1,
    borderColor: '#1D2A4D',
    backgroundColor: '#0B1A33',
  },
  wallTile: { backgroundColor: '#162345' },
  portalTile: { backgroundColor: '#2B1A4A' },
  npcTile: { backgroundColor: '#FFCC00' },

  playerTile: {
    borderColor: '#4C6FFF',
    borderWidth: 2,
  },

  playerSprite: { ...StyleSheet.absoluteFillObject },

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
    paddingVertical: 14,
    paddingHorizontal: 28,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
    minWidth: 110,
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: 'white', fontWeight: '700' },

  dpadBtn: {
    width: 50,
    height: 40,
    borderRadius: 8,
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
});
