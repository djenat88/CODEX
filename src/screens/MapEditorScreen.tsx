import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import type { ScenePortal, UgcMap, UgcNpc, UgcScene } from '../types/ugc';
import { makeId } from '../utils/id';

type Props = NativeStackScreenProps<RootStackParamList, 'MapEditor'>;

type Mode = 'TILES' | 'PORTAL' | 'NPC';

export function MapEditorScreen({ navigation }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const isNarrow = windowWidth < 720;

  const {
    bundle,
    isLoading,
    error,
    resetDefault,
    updateMap,
    upsertPortal,
    removePortal,
    upsertNpc,
    removeNpc,
  } = useUgcLibrary();

  const scenes = bundle?.scenes ?? [];
  const maps = bundle?.maps ?? [];
  const portals = bundle?.portals ?? [];
  const npcs = bundle?.npcs ?? [];
  const encounters = bundle?.encounters ?? [];

  const [sceneId, setSceneId] = useState<string>(scenes[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('TILES');

  const scene = useMemo<UgcScene | null>(
    () => scenes.find((s) => s.id === sceneId) ?? scenes[0] ?? null,
    [scenes, sceneId]
  );

  const map = useMemo<UgcMap | null>(() => {
    const id = scene?.mapId;
    if (!id) return null;
    return maps.find((m) => m.id === id) ?? null;
  }, [maps, scene?.mapId]);

  const scenePortals = useMemo(() => portals.filter((p) => p.fromSceneId === (scene?.id ?? '')), [portals, scene?.id]);

  const sceneNpcs = useMemo<UgcNpc[]>(
    () => npcs.filter((n) => n.sceneId === (scene?.id ?? '')),
    [npcs, scene?.id]
  );

  const [toSceneId, setToSceneId] = useState<string>(() => {
    const alt = scenes.find((s) => s.id !== scenes[0]?.id);
    return alt?.id ?? scenes[0]?.id ?? '';
  });

  const [npcName, setNpcName] = useState('NPC');
  const [spawnX, setSpawnX] = useState('1');
  const [spawnY, setSpawnY] = useState('1');

  const [selectedNpcId, setSelectedNpcId] = useState<string | null>(null);
  const selectedNpc = useMemo(
    () => (selectedNpcId ? sceneNpcs.find((n) => n.id === selectedNpcId) ?? null : null),
    [sceneNpcs, selectedNpcId]
  );
  const [draftNpcName, setDraftNpcName] = useState('');
  const [draftEncounterId, setDraftEncounterId] = useState<string>('');

  useEffect(() => {
    if (!selectedNpc) {
      setDraftNpcName('');
      setDraftEncounterId('');
      return;
    }
    setDraftNpcName(selectedNpc.name);
    setDraftEncounterId(selectedNpc.encounterId ?? '');
  }, [selectedNpc?.id]);

  const toggleTile = async (x: number, y: number) => {
    if (!map) return;
    const idx = y * map.width + x;
    const current = map.tiles[idx] ?? 0;
    const nextTile = current === 1 ? 0 : 1;
    const nextTiles = map.tiles.slice();
    nextTiles[idx] = nextTile;
    await updateMap({ ...map, tiles: nextTiles });
  };

  const placePortal = async (x: number, y: number) => {
    if (!scene) return;
    if (!toSceneId) return;
    const toX = Number(spawnX);
    const toY = Number(spawnY);
    if (!Number.isFinite(toX) || !Number.isFinite(toY)) return;

    const existing = scenePortals.find((p) => p.fromX === x && p.fromY === y);
    const portal: ScenePortal = {
      id: existing?.id ?? makeId('portal'),
      label: existing?.label ?? 'Portal',
      fromSceneId: scene.id,
      fromX: x,
      fromY: y,
      toSceneId,
      toX,
      toY,
    };
    await upsertPortal(portal);
  };

  const placeNpc = async (x: number, y: number) => {
    if (!scene) return;

    const existing = sceneNpcs.find((n) => n.x === x && n.y === y);
    const npc = {
      id: existing?.id ?? makeId('npc'),
      name: npcName,
      role: 'TUTOR' as const,
      sceneId: scene.id,
      x,
      y,
    };
    await upsertNpc(npc);
    setSelectedNpcId(npc.id);
  };

  const saveSelectedNpc = async () => {
    if (!selectedNpc) return;
    const next: UgcNpc = {
      ...selectedNpc,
      name: draftNpcName.trim() || selectedNpc.name,
      encounterId: draftEncounterId ? draftEncounterId : undefined,
    };
    await upsertNpc(next);
  };

  const onNpcTilePress = async (x: number, y: number) => {
    const hit = sceneNpcs.find((n) => n.x === x && n.y === y) ?? null;
    if (hit) {
      setSelectedNpcId(hit.id);
      return;
    }

    if (selectedNpc) {
      await upsertNpc({ ...selectedNpc, x, y });
      return;
    }

    await placeNpc(x, y);
  };

  const onTilePress = async (x: number, y: number) => {
    if (mode === 'TILES') return toggleTile(x, y);
    if (mode === 'PORTAL') return placePortal(x, y);
    if (mode === 'NPC') return onNpcTilePress(x, y);
  };

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.muted}>Loading...</Text>
      </View>
    );
  }

  if (error || !bundle) {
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

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>Back</Text>
        </Pressable>
        <Pressable style={styles.btnSecondary} onPress={() => void resetDefault()}>
          <Text style={styles.btnText}>Reset</Text>
        </Pressable>
      </View>

      {isNarrow ? (
        <ScrollView style={styles.bodyScroll} contentContainerStyle={[styles.bodyScrollContent, styles.bodyNarrow]}>
          <View style={[styles.panelLeft, styles.panelNarrow]}>
          <Text style={styles.panelTitle}>Scene</Text>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {scenes.map((s) => {
              const active = s.id === (scene?.id ?? '');
              return (
                <Pressable
                  key={s.id}
                  style={[styles.listItem, active && styles.listItemActive]}
                  onPress={() => setSceneId(s.id)}
                >
                  <Text style={styles.listTitle}>{s.name}</Text>
                  <Text style={styles.listMeta}>{s.type}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={[styles.panelTitle, { marginTop: 6 }]}>Mode</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              style={[styles.btnSmall, mode === 'TILES' && styles.btnSmallActive]}
              onPress={() => setMode('TILES')}
            >
              <Text style={styles.btnText}>Tiles</Text>
            </Pressable>
            <Pressable
              style={[styles.btnSmall, mode === 'PORTAL' && styles.btnSmallActive]}
              onPress={() => setMode('PORTAL')}
            >
              <Text style={styles.btnText}>Portal</Text>
            </Pressable>
            <Pressable
              style={[styles.btnSmall, mode === 'NPC' && styles.btnSmallActive]}
              onPress={() => setMode('NPC')}
            >
              <Text style={styles.btnText}>NPC</Text>
            </Pressable>
          </View>

          {mode === 'PORTAL' && (
            <View style={{ gap: 10, marginTop: 10 }}>
              <Text style={styles.panelTitle}>Portal Target</Text>
              <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
                {scenes
                  .filter((s) => s.id !== (scene?.id ?? ''))
                  .map((s) => {
                    const active = s.id === toSceneId;
                    return (
                      <Pressable
                        key={s.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setToSceneId(s.id)}
                      >
                        <Text style={styles.btnText}>{s.name}</Text>
                      </Pressable>
                    );
                  })}
              </ScrollView>

              <Text style={styles.muted}>Spawn (toX,toY)</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  value={spawnX}
                  onChangeText={setSpawnX}
                  keyboardType="number-pad"
                  style={styles.input}
                />
                <TextInput
                  value={spawnY}
                  onChangeText={setSpawnY}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <Text style={styles.hint}>Portal 모드에서 타일을 누르면 그 위치에 포털이 생깁니다.</Text>
            </View>
          )}

          {mode === 'NPC' && (
            <View style={{ gap: 10, marginTop: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={styles.panelTitle}>NPC</Text>
                <Pressable style={styles.btnTiny} onPress={() => setSelectedNpcId(null)}>
                  <Text style={styles.btnText}>Clear</Text>
                </Pressable>
              </View>

              {!selectedNpc ? (
                <>
                  <Text style={styles.muted}>New NPC name</Text>
                  <TextInput
                    value={npcName}
                    onChangeText={setNpcName}
                    placeholder="NPC name"
                    placeholderTextColor="#6B7B9C"
                    style={styles.input}
                  />
                  <Text style={styles.hint}>NPC 모드에서 빈 타일을 누르면 새 NPC가 생깁니다.</Text>
                </>
              ) : (
                <>
                  <Text style={styles.muted}>Selected: {selectedNpc.name}</Text>
                  <TextInput
                    value={draftNpcName}
                    onChangeText={setDraftNpcName}
                    placeholder="NPC name"
                    placeholderTextColor="#6B7B9C"
                    style={styles.input}
                  />

                  <Text style={styles.muted}>Encounter</Text>
                  <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
                    <Pressable
                      style={[styles.chip, draftEncounterId === '' && styles.chipActive]}
                      onPress={() => setDraftEncounterId('')}
                    >
                      <Text style={styles.btnText}>(none)</Text>
                    </Pressable>
                    {encounters.map((e) => {
                      const active = e.id === draftEncounterId;
                      return (
                        <Pressable
                          key={e.id}
                          style={[styles.chip, active && styles.chipActive]}
                          onPress={() => setDraftEncounterId(e.id)}
                        >
                          <Text style={styles.btnText}>{e.title}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <Pressable style={styles.btn} onPress={() => void saveSelectedNpc()}>
                    <Text style={styles.btnText}>Save</Text>
                  </Pressable>
                  <Text style={styles.hint}>NPC 위를 누르면 선택. 선택 후 빈 타일을 누르면 이동.</Text>
                </>
              )}
            </View>
          )}
          </View>

          <View style={[styles.panelRight, styles.panelNarrow]}>
          <Text style={styles.panelTitle}>Map</Text>
          {!map ? (
            <Text style={styles.muted}>(no map)</Text>
          ) : (
            <View style={{ gap: 12 }}>
              <Text style={styles.muted}>
                {map.name} ({map.width}x{map.height})
              </Text>

              <View style={styles.mapWrap}>
                <View style={[styles.mapViewport, isNarrow && styles.mapViewportNarrow]}>
                  <ScrollView
                    horizontal
                    directionalLockEnabled
                    nestedScrollEnabled
                    decelerationRate="fast"
                    showsHorizontalScrollIndicator
                  >
                    <ScrollView
                      directionalLockEnabled
                      nestedScrollEnabled
                      decelerationRate="fast"
                      showsVerticalScrollIndicator
                    >
                      <View style={[styles.grid, { width: TILE * map.width }]}>
                        {Array.from({ length: map.width * map.height }, (_, idx) => {
                          const x = idx % map.width;
                          const y = Math.floor(idx / map.width);
                          const tile = map.tiles[idx] ?? 0;
                          const isWall = tile === 1;
                          const hasPortal = scenePortals.some((p) => p.fromX === x && p.fromY === y);
                          const hasNpc = sceneNpcs.some((n) => n.x === x && n.y === y);
                          return (
                            <Pressable
                              key={idx}
                              onPress={() => void onTilePress(x, y)}
                              style={[
                                styles.tile,
                                isWall && styles.wallTile,
                                hasPortal && styles.portalTile,
                                hasNpc && styles.npcTile,
                              ]}
                            />
                          );
                        })}
                      </View>
                    </ScrollView>
                  </ScrollView>
                </View>
              </View>

              <Text style={styles.panelTitle}>Portals (from this scene)</Text>
              {scenePortals.length === 0 ? (
                <Text style={styles.muted}>(none)</Text>
              ) : (
                <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                  {scenePortals.map((p) => (
                    <View key={p.id} style={styles.portalRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.listTitle}>{p.label}</Text>
                        <Text style={styles.listMeta}>
                          ({p.fromX},{p.fromY}) → {p.toSceneId} ({p.toX},{p.toY})
                        </Text>
                      </View>
                      <Pressable style={styles.btnSmallDanger} onPress={() => void removePortal(p.id)}>
                        <Text style={styles.btnText}>Del</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              )}

              <Text style={styles.panelTitle}>NPCs (in this scene)</Text>
              {sceneNpcs.length === 0 ? (
                <Text style={styles.muted}>(none)</Text>
              ) : (
                <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                  {sceneNpcs.map((n) => (
                    <View key={n.id} style={[styles.portalRow, n.id === selectedNpcId && styles.portalRowActive]}>
                      <Pressable style={{ flex: 1 }} onPress={() => setSelectedNpcId(n.id)}>
                        <Text style={styles.listTitle}>{n.name}</Text>
                        <Text style={styles.listMeta}>
                          ({n.x},{n.y}) • {n.role}{n.encounterId ? ` • ${n.encounterId}` : ''}
                        </Text>
                      </Pressable>
                      <Pressable
                        style={styles.btnSmallDanger}
                        onPress={() => {
                          if (n.id === selectedNpcId) setSelectedNpcId(null);
                          void removeNpc(n.id);
                        }}
                      >
                        <Text style={styles.btnText}>Del</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              )}

              <Text style={styles.hint}>
                Tiles: 탭하면 벽(1)/바닥(0) 토글.\nPortal: 포털은 보라색으로 표시됩니다.\nNPC: NPC는 노란색으로 표시됩니다.
              </Text>
            </View>
          )}
          </View>
        </ScrollView>
      ) : (
        <View style={styles.body}>
          <View style={styles.panelLeft}>
            <Text style={styles.panelTitle}>Scene</Text>
            <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              {scenes.map((s) => {
                const active = s.id === (scene?.id ?? '');
                return (
                  <Pressable
                    key={s.id}
                    style={[styles.listItem, active && styles.listItemActive]}
                    onPress={() => setSceneId(s.id)}
                  >
                    <Text style={styles.listTitle}>{s.name}</Text>
                    <Text style={styles.listMeta}>{s.type}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={[styles.panelTitle, { marginTop: 6 }]}>Mode</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                style={[styles.btnSmall, mode === 'TILES' && styles.btnSmallActive]}
                onPress={() => setMode('TILES')}
              >
                <Text style={styles.btnText}>Tiles</Text>
              </Pressable>
              <Pressable
                style={[styles.btnSmall, mode === 'PORTAL' && styles.btnSmallActive]}
                onPress={() => setMode('PORTAL')}
              >
                <Text style={styles.btnText}>Portal</Text>
              </Pressable>
              <Pressable
                style={[styles.btnSmall, mode === 'NPC' && styles.btnSmallActive]}
                onPress={() => setMode('NPC')}
              >
                <Text style={styles.btnText}>NPC</Text>
              </Pressable>
            </View>

            {mode === 'PORTAL' && (
              <View style={{ gap: 10, marginTop: 10 }}>
                <Text style={styles.panelTitle}>Portal Target</Text>
                <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
                  {scenes
                    .filter((s) => s.id !== (scene?.id ?? ''))
                    .map((s) => {
                      const active = s.id === toSceneId;
                      return (
                        <Pressable
                          key={s.id}
                          style={[styles.chip, active && styles.chipActive]}
                          onPress={() => setToSceneId(s.id)}
                        >
                          <Text style={styles.btnText}>{s.name}</Text>
                        </Pressable>
                      );
                    })}
                </ScrollView>

                <Text style={styles.muted}>Spawn (toX,toY)</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput
                    value={spawnX}
                    onChangeText={setSpawnX}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                  <TextInput
                    value={spawnY}
                    onChangeText={setSpawnY}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </View>
                <Text style={styles.hint}>Portal 모드에서 타일을 누르면 그 위치에 포털이 생깁니다.</Text>
              </View>
            )}

            {mode === 'NPC' && (
              <View style={{ gap: 10, marginTop: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={styles.panelTitle}>NPC</Text>
                  <Pressable style={styles.btnTiny} onPress={() => setSelectedNpcId(null)}>
                    <Text style={styles.btnText}>Clear</Text>
                  </Pressable>
                </View>

                {!selectedNpc ? (
                  <>
                    <Text style={styles.muted}>New NPC name</Text>
                    <TextInput
                      value={npcName}
                      onChangeText={setNpcName}
                      placeholder="NPC name"
                      placeholderTextColor="#6B7B9C"
                      style={styles.input}
                    />
                    <Text style={styles.hint}>NPC 모드에서 빈 타일을 누르면 새 NPC가 생깁니다.</Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.muted}>Selected: {selectedNpc.name}</Text>
                    <TextInput
                      value={draftNpcName}
                      onChangeText={setDraftNpcName}
                      placeholder="NPC name"
                      placeholderTextColor="#6B7B9C"
                      style={styles.input}
                    />

                    <Text style={styles.muted}>Encounter</Text>
                    <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
                      <Pressable
                        style={[styles.chip, draftEncounterId === '' && styles.chipActive]}
                        onPress={() => setDraftEncounterId('')}
                      >
                        <Text style={styles.btnText}>(none)</Text>
                      </Pressable>
                      {encounters.map((e) => {
                        const active = e.id === draftEncounterId;
                        return (
                          <Pressable
                            key={e.id}
                            style={[styles.chip, active && styles.chipActive]}
                            onPress={() => setDraftEncounterId(e.id)}
                          >
                            <Text style={styles.btnText}>{e.title}</Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <Pressable style={styles.btn} onPress={() => void saveSelectedNpc()}>
                      <Text style={styles.btnText}>Save</Text>
                    </Pressable>
                    <Text style={styles.hint}>NPC 위를 누르면 선택. 선택 후 빈 타일을 누르면 이동.</Text>
                  </>
                )}
              </View>
            )}
          </View>

          <View style={styles.panelRight}>
            <Text style={styles.panelTitle}>Map</Text>
            {!map ? (
              <Text style={styles.muted}>(no map)</Text>
            ) : (
              <View style={{ gap: 12 }}>
                <Text style={styles.muted}>
                  {map.name} ({map.width}x{map.height})
                </Text>

                <View style={styles.mapWrap}>
                  <View style={styles.mapViewport}>
                    <ScrollView
                      horizontal
                      directionalLockEnabled
                      nestedScrollEnabled
                      decelerationRate="fast"
                      showsHorizontalScrollIndicator
                    >
                      <ScrollView
                        directionalLockEnabled
                        nestedScrollEnabled
                        decelerationRate="fast"
                        showsVerticalScrollIndicator
                      >
                        <View style={[styles.grid, { width: TILE * map.width }]}>
                          {Array.from({ length: map.width * map.height }, (_, idx) => {
                            const x = idx % map.width;
                            const y = Math.floor(idx / map.width);
                            const tile = map.tiles[idx] ?? 0;
                            const isWall = tile === 1;
                            const hasPortal = scenePortals.some((p) => p.fromX === x && p.fromY === y);
                            const hasNpc = sceneNpcs.some((n) => n.x === x && n.y === y);
                            return (
                              <Pressable
                                key={idx}
                                onPress={() => void onTilePress(x, y)}
                                style={[
                                  styles.tile,
                                  isWall && styles.wallTile,
                                  hasPortal && styles.portalTile,
                                  hasNpc && styles.npcTile,
                                ]}
                              />
                            );
                          })}
                        </View>
                      </ScrollView>
                    </ScrollView>
                  </View>
                </View>

                <Text style={styles.panelTitle}>Portals (from this scene)</Text>
                {scenePortals.length === 0 ? (
                  <Text style={styles.muted}>(none)</Text>
                ) : (
                  <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                    {scenePortals.map((p) => (
                      <View key={p.id} style={styles.portalRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.listTitle}>{p.label}</Text>
                          <Text style={styles.listMeta}>
                            ({p.fromX},{p.fromY}) → {p.toSceneId} ({p.toX},{p.toY})
                          </Text>
                        </View>
                        <Pressable style={styles.btnSmallDanger} onPress={() => void removePortal(p.id)}>
                          <Text style={styles.btnText}>Del</Text>
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                )}

                <Text style={styles.panelTitle}>NPCs (in this scene)</Text>
                {sceneNpcs.length === 0 ? (
                  <Text style={styles.muted}>(none)</Text>
                ) : (
                  <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                    {sceneNpcs.map((n) => (
                      <View key={n.id} style={[styles.portalRow, n.id === selectedNpcId && styles.portalRowActive]}>
                        <Pressable style={{ flex: 1 }} onPress={() => setSelectedNpcId(n.id)}>
                          <Text style={styles.listTitle}>{n.name}</Text>
                          <Text style={styles.listMeta}>
                            ({n.x},{n.y}) • {n.role}{n.encounterId ? ` • ${n.encounterId}` : ''}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={styles.btnSmallDanger}
                          onPress={() => {
                            if (n.id === selectedNpcId) setSelectedNpcId(null);
                            void removeNpc(n.id);
                          }}
                        >
                          <Text style={styles.btnText}>Del</Text>
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                )}

                <Text style={styles.hint}>
                  Tiles: 탭하면 벽(1)/바닥(0) 토글.\nPortal: 포털은 보라색으로 표시됩니다.\nNPC: NPC는 노란색으로 표시됩니다.
                </Text>
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const TILE = 26;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#0B1020', gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  headerRow: { flexDirection: 'row', gap: 10 },
  body: { flex: 1, flexDirection: 'row', gap: 12 },
  bodyNarrow: { flexDirection: 'column' },
  bodyScroll: { flex: 1 },
  bodyScrollContent: { gap: 12, paddingBottom: 18 },

  panelLeft: {
    width: 260,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  panelRight: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  panelNarrow: { width: '100%' },

  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8' },
  hint: { color: '#98A4C6', fontSize: 12 },
  panelTitle: { color: 'white', fontWeight: '900', fontSize: 14 },

  listItem: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 10,
    backgroundColor: '#101A35',
    gap: 4,
  },
  listItemActive: { backgroundColor: '#13224A' },
  listTitle: { color: 'white', fontWeight: '800' },
  listMeta: { color: '#98A4C6', fontSize: 12 },

  btn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#13224A',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnSecondary: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnText: { color: 'white', fontWeight: '900' },

  btnTiny: {
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },

  btnSmall: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnSmallActive: { backgroundColor: '#4C6FFF' },
  btnSmallDanger: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: '#3A1630',
    borderWidth: 1,
    borderColor: '#6A2A68',
  },

  chip: {
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  chipActive: { backgroundColor: '#4C6FFF' },

  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 10,
    color: 'white',
    backgroundColor: '#0B1020',
    textAlign: 'center',
  },

  mapWrap: {
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 10,
    backgroundColor: '#0B1020',
    alignSelf: 'flex-start',
  },
  mapViewport: { maxWidth: '100%', maxHeight: 520 },
  mapViewportNarrow: { maxHeight: 360 },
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
  npcTile: { backgroundColor: '#6B5A12' },

  portalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 10,
    backgroundColor: '#101A35',
  },
  portalRowActive: { backgroundColor: '#13224A' },
});
