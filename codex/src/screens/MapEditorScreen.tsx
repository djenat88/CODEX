import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';

type Props = NativeStackScreenProps<RootStackParamList, 'MapEditor'>;

const PROFILES = [
  { id: 'profile1', name: '프로필1', icon: '📁' },
  { id: 'profile2', name: '프로필2', icon: '📁' },
  { id: 'profile3', name: '프로필3', icon: '📁' },
];

const ALL_TILES = [
  { id: 0, name: '바닥', color: '#0B1A33', dot: '🟦' },
  { id: 1, name: '벽', color: '#162345', dot: '⬛' },
  { id: 2, name: '물', color: '#0E3A66', dot: '💧' },
  { id: 3, name: '잔디', color: '#81B639', dot: '🌿' },
  { id: 4, name: '나무', color: '#2D7548', dot: '🌲' },
  { id: 5, name: '건물', color: '#8B5A3C', dot: '🏠' },
];

export function MapEditorScreen({ navigation }: Props) {
  const { bundle, updateMap, isLoading } = useUgcLibrary();
  const [selectedTile, setSelectedTile] = useState(1);
  const [selectedProfile, setSelectedProfile] = useState('profile1');
  const [zoom, setZoom] = useState(1);

  const currentMap = bundle?.maps?.[0];
  const currentScene = bundle?.scenes?.[0];
  const mapWidth = currentMap?.width ?? 10;
  const mapHeight = currentMap?.height ?? 10;
  const mapTiles = currentMap?.tiles ?? [];
  const mapContainerHeight = mapHeight * 24 + 16 * 2 + 2 * 2;
  const mapContainerWidth = mapWidth * 24 + 16 * 2 + 2 * 2;
  const minMapSize = 6;
  const maxMapSize = 30;
  
  const portals = bundle?.portals?.filter(p => p.fromSceneId === currentScene?.id) ?? [];
  const npcs = bundle?.npcs?.filter(n => n.sceneId === currentScene?.id) ?? [];
  const playerPos = { x: 4, y: 7 };

  if (isLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#4C6FFF" />
      </View>
    );
  }

  const handleTilePress = async (x: number, y: number) => {
    if (!currentMap) return;
    const index = y * mapWidth + x;
    const newTiles = [...mapTiles];
    newTiles[index] = selectedTile;
    await updateMap({ ...currentMap, tiles: newTiles });
  };

  const resizeMap = async (nextWidth: number, nextHeight: number) => {
    if (!currentMap) return;
    const clampedW = Math.max(minMapSize, Math.min(maxMapSize, nextWidth));
    const clampedH = Math.max(minMapSize, Math.min(maxMapSize, nextHeight));
    if (clampedW === mapWidth && clampedH === mapHeight) return;

    const nextTiles = Array.from({ length: clampedW * clampedH }, (_, i) => {
      const x = i % clampedW;
      const y = Math.floor(i / clampedW);
      if (x < mapWidth && y < mapHeight) {
        return mapTiles[y * mapWidth + x] ?? 0;
      }
      return 0;
    });

    await updateMap({ ...currentMap, width: clampedW, height: clampedH, tiles: nextTiles });
  };

  const handleWheel = (e: any) => {
    if (Platform.OS !== 'web') return;
    const deltaY = e?.nativeEvent?.deltaY ?? 0;
    const step = 0.1;
    const minZoom = 0.6;
    const maxZoom = 2.0;
    // 휠 내림(아래로) = 확대, 휠 올림(위로) = 축소
    const next = deltaY > 0 ? zoom + step : zoom - step;
    const clamped = Math.max(minZoom, Math.min(maxZoom, next));
    setZoom(clamped);
  };

  const mapScaleStyle = useMemo(() => ({ transform: [{ scale: zoom }] }), [zoom]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>맵 에디터</Text>
      </View>

      <View style={styles.profileSection}>
        <Text style={styles.sectionLabel}>프로필</Text>
        <View style={styles.profileRow}>
          {PROFILES.map((profile) => (
            <Pressable
              key={profile.id}
              style={[
                styles.profileButton,
                selectedProfile === profile.id && styles.profileButtonActive,
              ]}
              onPress={() => setSelectedProfile(profile.id)}
            >
              <Text style={{ fontSize: 32 }}>{profile.icon}</Text>
              <Text style={styles.profileName}>{profile.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[styles.mapSection, { height: mapContainerHeight, width: mapContainerWidth }]}>
        <ScrollView
          style={styles.mapContainer}
          contentContainerStyle={styles.mapViewport}
          scrollEnabled
          {...(Platform.OS === 'web' ? ({ onWheel: handleWheel } as any) : {})}
        >
          <View style={[styles.map, mapScaleStyle]}>
          {Array.from({ length: mapHeight }).map((_, y) => (
            <View key={y} style={styles.row}>
              {Array.from({ length: mapWidth }).map((_, x) => {
                const index = y * mapWidth + x;
                const tileId = mapTiles[index] ?? 0;
                const tile = ALL_TILES[tileId] || ALL_TILES[0];
                const portal = portals.find(p => p.fromX === x && p.fromY === y);
                const npc = npcs.find(n => n.x === x && n.y === y);
                const isPlayer = playerPos.x === x && playerPos.y === y;
                
                return (
                  <Pressable
                    key={x}
                    style={[styles.tile, { backgroundColor: tile.color }]}
                    onPress={() => handleTilePress(x, y)}
                  >
                    {tileId !== 0 && <Text style={styles.tileIcon}>{tile.dot}</Text>}
                    {isPlayer && <Text style={styles.entity}>🧑</Text>}
                    {portal && <Text style={styles.entity}>🌀</Text>}
                    {npc && <Text style={styles.entity}>👤</Text>}
                  </Pressable>
                );
              })}
            </View>
          ))}
          </View>
        </ScrollView>

        <View style={styles.mapResizeControls}>
          <Pressable
            style={styles.mapResizeButton}
            onPress={() => resizeMap(mapWidth + 1, mapHeight + 1)}
          >
            <Text style={styles.mapResizeText}>+</Text>
          </Pressable>
          <Pressable
            style={styles.mapResizeButton}
            onPress={() => resizeMap(mapWidth - 1, mapHeight - 1)}
          >
            <Text style={styles.mapResizeText}>-</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.palette}>
        <Text style={styles.paletteTitle}>타일 선택</Text>
        <ScrollView horizontal>
          <View style={styles.paletteRow}>
            {ALL_TILES.map((tile) => (
              <Pressable
                key={tile.id}
                style={[
                  styles.paletteItem,
                  selectedTile === tile.id && styles.paletteItemActive,
                ]}
                onPress={() => setSelectedTile(tile.id)}
              >
                <View style={[styles.palettePreview, { backgroundColor: tile.color }]}>
                  <Text style={styles.paletteDot}>{tile.dot}</Text>
                </View>
                <Text style={styles.paletteName}>{tile.name}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1020' },
  header: { padding: 16, backgroundColor: '#101A35', borderBottomWidth: 2, borderBottomColor: '#1D2A4D' },
  title: { fontSize: 18, fontWeight: 'bold', color: '#FFF' },
  profileSection: {
    borderBottomWidth: 2,
    borderBottomColor: '#1D2A4D',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#101A35',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8B9DC3',
    marginBottom: 10,
    textTransform: 'uppercase',
  },
  profileRow: {
    flexDirection: 'row',
    gap: 16,
  },
  profileButton: {
    alignItems: 'center',
    gap: 4,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#0B1020',
    borderWidth: 2,
    borderColor: '#1D2A4D',
  },
  profileButtonActive: {
    borderColor: '#4C6FFF',
    backgroundColor: '#1A2645',
  },
  profileName: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8B9DC3',
  },
  mapSection: {
    backgroundColor: '#0B1020',
    alignSelf: 'center',
    position: 'relative',
    overflow: 'visible',
    zIndex: 1,
  },
  mapContainer: { flex: 1, zIndex: 0 },
  mapViewport: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  map: {
    padding: 16,
    alignSelf: 'center',
    borderWidth: 2,
    borderColor: '#2A3C68',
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
  row: { flexDirection: 'row' },
  tile: { width: 24, height: 24, borderWidth: 0.5, borderColor: '#1D2A4D', alignItems: 'center', justifyContent: 'center' },
  tileIcon: { fontSize: 10, opacity: 0.5 },
  entity: { position: 'absolute', fontSize: 14 },
  palette: {
    padding: 16,
    backgroundColor: '#101A35',
    borderTopWidth: 2,
    borderTopColor: '#1D2A4D',
    marginTop: -12,
  },
  paletteTitle: { fontSize: 12, fontWeight: 'bold', color: '#8B9DC3', marginBottom: 8 },
  paletteRow: { flexDirection: 'row', gap: 12 },
  paletteItem: { alignItems: 'center', padding: 8, borderRadius: 8, backgroundColor: '#0B1020', borderWidth: 2, borderColor: '#1D2A4D' },
  paletteItemActive: { borderColor: '#4C6FFF', backgroundColor: '#1A2645' },
  palettePreview: { width: 40, height: 40, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  paletteDot: { fontSize: 20 },
  paletteName: { fontSize: 10, color: '#8B9DC3', marginTop: 4 },
});