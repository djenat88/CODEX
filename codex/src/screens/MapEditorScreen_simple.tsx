import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useState, useEffect } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ActivityIndicator,
} from 'react-native';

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
  { id: 3, name: '잔디', color: '#12402A', dot: '🌿' },
  { id: 4, name: '나무', color: '#2D7548', dot: '🌲' },
  { id: 5, name: '건물', color: '#8B5A3C', dot: '🏠' },
];

export function MapEditorScreen({ navigation }: Props) {
  const { bundle, updateMap, isLoading } = useUgcLibrary();
  const [selectedProfile, setSelectedProfile] = useState('profile1');
  const [selectedTile, setSelectedTile] = useState(1);

  // 실제 게임 맵 가져오기 (Starter Town)
  const currentMap = bundle?.maps?.[0];
  const currentScene = bundle?.scenes?.[0]; // Starter Town 씬
  const mapWidth = currentMap?.width ?? 16;
  const mapHeight = currentMap?.height ?? 12;
  const mapTiles = currentMap?.tiles ?? new Array(mapWidth * mapHeight).fill(0);
  
  // 포탈과 NPC 가져오기
  const portals = bundle?.portals?.filter(p => p.fromSceneId === currentScene?.id) ?? [];
  const npcs = bundle?.npcs?.filter(n => n.sceneId === currentScene?.id) ?? [];
  
  // 플레이어 초기 위치 (GameScreen.tsx 기본값과 동일)
  const playerPos = { x: 4, y: 7 };

  // 로딩 중일 때만 스피너 표시
  if (isLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#4C6FFF" />
        <Text style={{ color: '#8B9DC3', marginTop: 16 }}>맵 로딩 중...</Text>
      </View>
    );
  }

  const handleMapTilePress = async (x: number, y: number) => {
    if (!currentMap) return;
    const index = y * mapWidth + x;
    const newTiles = [...mapTiles];
    newTiles[index] = selectedTile;
    // 실제 게임 맵에 저장!
    await updateMap({ ...currentMap, tiles: newTiles });
  };

  const handleClearMap = async () => {
    if (!currentMap) return;
    const emptyTiles = new Array(mapWidth * mapHeight).fill(0);
    await updateMap({ ...currentMap, tiles: emptyTiles });
  };

  return (
    <View style={styles.container}>
      {/* 상단 프로필 */}
      <View style={styles.profileSection}>
        <Text style={styles.sectionLabel}>프로필 (Starter Town 맵 편집 중)</Text>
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

      {/* 중간 맵 */}
      <View style={styles.mapSection}>
        <View style={styles.mapHeader}>
          <Text style={styles.mapTitle}>맵 편집 (실시간 저장)</Text>
          <Pressable 
            style={styles.clearButton} 
            onPress={handleClearMap}
          >
            <Text style={styles.clearButtonText}>초기화</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.mapScrollContent}>
          <View style={styles.mapCanvas}>
            {Array.from({ length: mapHeight }).map((_, y) => (
              <View key={y} style={{ flexDirection: 'row' }}>
                {Array.from({ length: mapWidth }).map((_, x) => {
                  const index = y * mapWidth + x;
                  const tileId = mapTiles[index] ?? 0;
                  const tile = ALL_TILES[tileId] || ALL_TILES[0];
                  
                  // 이 위치에 포탈이나 NPC가 있는지 확인
                  const portal = portals.find(p => p.fromX === x && p.fromY === y);
                  const npc = npcs.find(n => n.x === x && n.y === y);
                  const isPlayer = playerPos.x === x && playerPos.y === y;
                  
                  return (
                    <Pressable
                      key={x}
                      style={[styles.mapTile, { backgroundColor: tile.color }]}
                      onPress={() => handleMapTilePress(x, y)}
                    >
                      {/* 타일 아이콘 */}
                      <Text style={styles.tileIcon}>{tile.dot}</Text>
                      
                      {/* 플레이어 표시 */}
                      {isPlayer && (
                        <View style={styles.playerOverlay}>
                          <Text style={styles.playerText}>🧑</Text>
                        </View>
                      )}
                      {/* 포탈 표시 */}
                      {portal && (
                        <View style={styles.portalOverlay}>
                          <Text style={styles.portalText}>🌀</Text>
                        </View>
                      )}
                      {/* NPC 표시 */}
                      {npc && (
                        <View style={styles.npcOverlay}>
                          <Text style={styles.npcText}>👤</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>

      {/* 타일 팔레트 */}
      <View style={styles.paletteSection}>
        <Text style={styles.sectionLabel}>꾸미기 요소</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.paletteScroll}>
            {ALL_TILES.map((tile) => {
              const tileData = getTilePixelData(tile.id);
              if (!tileData) return null;
              return ((
              <Pressable
                key={tile.id}
                style={[
                  styles.paletteItem,
                  selectedTile === tile.id && styles.paletteItemActive,
                ]}
                onPress={() => setSelectedTile(tile.id)}
              >
                <View style={[styles.tilePreview, { backgroundColor: tile.color }]}>
                  <Text style={styles.tilePreviewIcon}>{tile.dot}</Text>
                </View>
                <Text style={styles.paletteName}>{tile.name}</Text>
              </Pressable>
            )
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1020',
  },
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
    flex: 1,
  },
  mapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#101A35',
    borderBottomWidth: 1,
    borderBottomColor: '#1D2A4D',
  },
  mapTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  clearButton: {
    backgroundColor: '#2A3C68',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  clearButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  mapScrollContent: {
    padding: 16,
    alignItems: 'center',
  },
  mapCanvas: {
    borderWidth: 2,
    borderColor: '#2A3C68',
  },
  mapTile: {
    width: 24,
    height: 24,
    borderWidth: 0.5,
    borderColor: '#1D2A4D',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(47, 230, 255, 0.3)',
  },
  portalText: {
    fontSize: 16,
  },
  tileIcon: {
    fontSize: 12,
    opacity: 0.6,
  },
  npcOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 212, 74, 0.3)',
  },
  npcText: {
    fontSize: 16,
  },
  playerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(76, 111, 255, 0.3)',
  },
  playerText: {
    fontSize: 16,
  },
  },
  paletteSection: {
    borderTopWidth: 2,
    borderTopColor: '#1D2A4D',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#101A35',
  },
  paletteScroll: {
    flexDirection: 'row',
    gap: 12,
  },
  paletteItem: {
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#0B1020',
    borderWidth: 2,
    borderColor: '#1D2A4D',
  },
  paletteItemActive: {
    borderColor: '#4C6FFF',
    backgroundColor: '#1A2645',
  },
  tilePreview: {
    width: 40,
    height: 40,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tilePreviewIcon: {
    fontSize: 24,
  },
  paletteName: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8B9DC3',
  },
});
