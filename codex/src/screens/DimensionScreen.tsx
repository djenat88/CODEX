import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Platform } from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import type { ScenePortal, TrashedWorld, UgcScene } from '../types/ugc';
import { generateId } from '../utils/id';
import { ScreenTransition } from '../navigation/ScreenTransition';
import { TrashIcon } from '../components/TrashIcon';

type Props = NativeStackScreenProps<RootStackParamList, 'Dimension'>;

function HoldToDeleteButton(props: {
  label?: string;
  holdMs?: number;
  onHoldComplete: () => void;
}) {
  const { label = '길게삭제', holdMs = 450, onHoldComplete } = props;
  const progress = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      progress.stopAnimation();
    };
  }, [progress]);

  const start = () => {
    completedRef.current = false;
    progress.stopAnimation();
    progress.setValue(0);

    Animated.timing(progress, {
      toValue: 1,
      duration: holdMs,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) return;
      if (completedRef.current) return;
      completedRef.current = true;
      onHoldComplete();
    });

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      // Safety: Animated callback should fire; this is just a fallback.
      if (completedRef.current) return;
      completedRef.current = true;
      onHoldComplete();
    }, holdMs + 30);
  };

  const cancel = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    progress.stopAnimation();
    progress.setValue(0);
    completedRef.current = false;
  };

  const barScaleX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <Pressable
      style={styles.btnSmallSecondary}
      onPressIn={start}
      onPressOut={cancel}
      onPress={() => {
        // Intentional: requires hold.
      }}
    >
      <Text style={styles.btnSmallText}>{label}</Text>
      <View style={styles.holdGaugeTrack} pointerEvents="none">
        <Animated.View style={[styles.holdGaugeFill, { transform: [{ scaleX: barScaleX }] }]} />
      </View>
    </Pressable>
  );
}

export function DimensionScreen({ navigation }: Props) {
  const { bundle, isLoading, error, saveBundle } = useUgcLibrary();
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [sceneNameDraft, setSceneNameDraft] = useState('');
  const [editingPortalId, setEditingPortalId] = useState<string | null>(null);
  const [portalNameDraft, setPortalNameDraft] = useState('');
  const worldScrollViewRef = useRef<ScrollView>(null);
  const [isTransitionVisible, setIsTransitionVisible] = useState(false);
  const [isTrashOpen, setIsTrashOpen] = useState(false);

  useEffect(() => {
    setIsTransitionVisible(true);
  }, []);

  const scenes = bundle?.scenes ?? [];
  const portals = bundle?.portals ?? [];
  const trashWorlds = bundle?.trash?.worlds ?? [];

  const selectedScene = useMemo(
    () => scenes.find((s) => s.id === editingSceneId) ?? null,
    [scenes, editingSceneId]
  );

  // 포탈 이름으로 그룹화 (같은 이름 = 연결됨)
  const portalGroups = useMemo(() => {
    const groups = new Map<string, ScenePortal[]>();
    for (const p of portals) {
      const name = p.label || '(이름 없음)';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(p);
    }
    return groups;
  }, [portals]);

  const createNewScene = async () => {
    if (!bundle) return;

    const sceneNum = scenes.length + 1;

    const mapId = generateId();
    const sceneId = generateId();
    const newScene: UgcScene = {
      id: sceneId,
      name: `새 월드 ${sceneNum}`,
      type: 'OVERWORLD',
      mapId,
    };

    const width = 10;
    const height = 10;
    const tiles = Array.from({ length: width * height }, () => 0);
    const blockers = Array.from({ length: width * height }, () => false);
    const newMap = {
      id: mapId,
      name: newScene.name,
      width,
      height,
      tiles,
      blockers,
    };

    const updated = {
      ...bundle,
      scenes: [...scenes, newScene],
      maps: [...(bundle.maps ?? []), newMap],
    };
    await saveBundle(updated);

    // Show it in the bottom list and allow immediate rename.
    setEditingSceneId(sceneId);
    setSceneNameDraft(newScene.name);
    // Nudge the horizontal list to the end on web so the new item is visible.
    requestAnimationFrame(() => {
      worldScrollViewRef.current?.scrollToEnd?.({ animated: true } as any);
    });
  };

  const startEditSceneName = (scene: UgcScene) => {
    setEditingSceneId(scene.id);
    setSceneNameDraft(scene.name ?? '');
  };

  const saveSceneName = async (sceneId: string) => {
    if (!bundle) return;
    const name = sceneNameDraft.trim();
    if (!name) return;

    const target = scenes.find((s) => s.id === sceneId);
    const updatedScenes = scenes.map((s) => (s.id === sceneId ? { ...s, name } : s));
    const updatedMaps = (bundle.maps ?? []).map((m) =>
      target?.mapId && m.id === target.mapId ? { ...m, name } : m
    );

    const updated = {
      ...bundle,
      scenes: updatedScenes,
      maps: updatedMaps,
    };
    await saveBundle(updated);
    setEditingSceneId(null);
  };

  const moveSceneToTrash = async (sceneId: string) => {
    if (!bundle) return;

    const target = scenes.find((s) => s.id === sceneId) ?? null;

    const targetMap = target?.mapId ? (bundle.maps ?? []).find((m) => m.id === target.mapId) ?? null : null;
    const targetNpcs = (bundle.npcs ?? []).filter((n) => n.sceneId === sceneId);
    const targetPortals = (bundle.portals ?? []).filter(
      (p) => p.fromSceneId === sceneId || p.toSceneId === sceneId
    );

    const trashed: TrashedWorld = {
      id: generateId(),
      deletedAt: Date.now(),
      scene: target ?? { id: sceneId, name: '(deleted)', type: 'OVERWORLD' },
      map: targetMap ?? undefined,
      npcs: targetNpcs,
      portals: targetPortals,
    };

    const updated = {
      ...bundle,
      scenes: scenes.filter((s) => s.id !== sceneId),
      portals: portals.filter((p) => p.fromSceneId !== sceneId && p.toSceneId !== sceneId),
      npcs: (bundle.npcs ?? []).filter((n) => n.sceneId !== sceneId),
      maps: target?.mapId ? (bundle.maps ?? []).filter((m) => m.id !== target.mapId) : (bundle.maps ?? []),
      trash: {
        worlds: [trashed, ...(bundle.trash?.worlds ?? [])],
      },
    };
    await saveBundle(updated);
    
    if (editingSceneId === sceneId) setEditingSceneId(null);
  };

  const restoreTrashedWorld = async (trashId: string) => {
    if (!bundle) return;
    const trash = bundle.trash?.worlds ?? [];
    const item = trash.find((w) => w.id === trashId);
    if (!item) return;

    const existingSceneIds = new Set((bundle.scenes ?? []).map((s) => s.id));
    const existingMapIds = new Set((bundle.maps ?? []).map((m) => m.id));
    const existingNpcIds = new Set((bundle.npcs ?? []).map((n) => n.id));
    const existingPortalIds = new Set((bundle.portals ?? []).map((p) => p.id));

    const oldSceneId = item.scene.id;
    const sceneId = existingSceneIds.has(oldSceneId) ? generateId() : oldSceneId;

    const oldMapId = item.scene.mapId;
    const restoredMapId = oldMapId && existingMapIds.has(oldMapId) ? generateId() : oldMapId;

    const scene: UgcScene = {
      ...item.scene,
      id: sceneId,
      mapId: restoredMapId ?? item.scene.mapId,
    };

    const map = item.map && restoredMapId ? { ...item.map, id: restoredMapId } : item.map;

    const npcs = (item.npcs ?? []).map((n) => {
      const id = existingNpcIds.has(n.id) ? generateId() : n.id;
      return { ...n, id, sceneId };
    });

    const portalsToRestore = (item.portals ?? []).map((p) => {
      const id = existingPortalIds.has(p.id) ? generateId() : p.id;
      return {
        ...p,
        id,
        fromSceneId: p.fromSceneId === oldSceneId ? sceneId : p.fromSceneId,
        toSceneId: p.toSceneId === oldSceneId ? sceneId : p.toSceneId,
      };
    });

    const next = {
      ...bundle,
      scenes: [...(bundle.scenes ?? []), scene],
      maps: map ? [...(bundle.maps ?? []), map] : (bundle.maps ?? []),
      npcs: [...(bundle.npcs ?? []), ...npcs],
      portals: [...(bundle.portals ?? []), ...portalsToRestore],
      trash: { worlds: trash.filter((w) => w.id !== trashId) },
    };

    await saveBundle(next);
  };

  const permanentlyDeleteTrashedWorld = async (trashId: string) => {
    if (!bundle) return;
    const trash = bundle.trash?.worlds ?? [];
    const next = {
      ...bundle,
      trash: { worlds: trash.filter((w) => w.id !== trashId) },
    };
    await saveBundle(next);
  };

  const startEditPortalName = (portal: ScenePortal) => {
    setEditingPortalId(portal.id);
    setPortalNameDraft(portal.label || '');
  };

  const savePortalName = async (portalId: string) => {
    if (!bundle) return;

    const oldPortal = portals.find((p) => p.id === portalId);
    if (!oldPortal) return;

    const newLabel = portalNameDraft.trim() || '포탈';

    // 같은 이름을 가진 다른 포탈 찾기 (자동 연결용)
    const partners = portals.filter(
      (p) => p.id !== portalId && p.label === newLabel
    );

    // 현재 포탈 업데이트
    let updatedPortals = portals.map((p) =>
      p.id === portalId ? { ...p, label: newLabel } : p
    );

    // 파트너가 있으면 양방향 연결
    if (partners.length > 0) {
      const partner = partners[0]; // 첫 번째 파트너와 연결
      updatedPortals = updatedPortals.map((p) => {
        if (p.id === portalId) {
          return {
            ...p,
            toSceneId: partner.fromSceneId,
            toX: partner.fromX,
            toY: partner.fromY,
          };
        }
        if (p.id === partner.id) {
          return {
            ...p,
            toSceneId: oldPortal.fromSceneId,
            toX: oldPortal.fromX,
            toY: oldPortal.fromY,
          };
        }
        return p;
      });
    }

    const updated = { ...bundle, portals: updatedPortals };
    await saveBundle(updated);
    setEditingPortalId(null);
  };

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.muted}>로딩 중...</Text>
      </View>
    );
  }

  if (error || !bundle) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>로드 실패</Text>
        <Text style={styles.muted}>{error ?? '알 수 없는 오류'}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>뒤로</Text>
        </Pressable>
        <Text style={styles.headerTitle}>차원 관리</Text>
        <View style={{ flex: 1 }} />
        <Pressable
          style={[styles.btnSecondary, { flexDirection: 'row', gap: 8, alignItems: 'center' }]}
          onPress={() => setIsTrashOpen(true)}
        >
          <TrashIcon size={16} color="#FFFFFF" />
          <Text style={styles.btnText}>휴지통</Text>
          <Text style={[styles.btnText, { opacity: 0.8 }]}>{trashWorlds.length}</Text>
        </Pressable>
      </View>

      <View style={styles.mainLayout}>
        {/* 상단 영역 */}
        <View style={styles.topRow}>
          {/* 왼쪽: 포탈 목록 */}
          <View style={styles.portalSection}>
            <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              {portals.map((portal) => {
                const isEditing = editingPortalId === portal.id;
                const portalIcon = 
                  portal.kind === 'SHOP_DOOR' ? '🏪' :
                  portal.kind === 'DOOR' ? '🚪' : '🌀';
                const fromScene = scenes.find((s) => s.id === portal.fromSceneId);
                
                return (
                  <View key={portal.id} style={styles.portalItem}>
                    <Text style={styles.portalIcon}>{portalIcon}</Text>
                    {isEditing ? (
                      <View style={{ flex: 1, gap: 8 }}>
                        <TextInput
                          value={portalNameDraft}
                          onChangeText={setPortalNameDraft}
                          style={styles.portalInput}
                          placeholder="포탈 이름 입력"
                          placeholderTextColor="#6F7CA3"
                          autoFocus
                        />
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <Pressable
                            style={styles.btnSmallPrimary}
                            onPress={() => void savePortalName(portal.id)}
                          >
                            <Text style={styles.btnSmallText}>저장</Text>
                          </Pressable>
                          <Pressable
                            style={styles.btnSmallSecondary}
                            onPress={() => setEditingPortalId(null)}
                          >
                            <Text style={styles.btnSmallText}>취소</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <Pressable 
                        style={styles.portalNameBox}
                        onPress={() => startEditPortalName(portal)}
                      >
                        <Text style={styles.portalNameText}>
                          {portal.label || '포탈이름'}
                        </Text>
                        <Text style={styles.portalLocationText}>
                          {fromScene?.name} ({portal.fromX}, {portal.fromY})
                        </Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
              {portals.length === 0 && (
                <Text style={styles.emptyText}>맵 에디터에서 포탈을 배치하세요</Text>
              )}
            </ScrollView>
          </View>

          {/* 오른쪽: 다른월드생성 버튼 */}
          <View style={styles.rightPanel}>
            <View style={styles.rightBottom}>
              <Pressable style={styles.createWorldButton} onPress={() => void createNewScene()}>
                <Text style={styles.createWorldButtonText}>+ 다른월드생성</Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* 하단: 월드 목록 (전체 너비) */}
        <View 
          style={styles.worldSection}
          {...(Platform.OS === 'web' ? {
            // @ts-ignore - Web-only prop
            onWheel: (e: any) => {
              const scrollAmount = e.deltaY;
              worldScrollViewRef.current?.scrollTo({
                x: ((worldScrollViewRef.current as any)?.contentOffset?.x || 0) + scrollAmount,
                animated: false,
              });
            },
          } : {})}
        >
          <ScrollView 
            ref={worldScrollViewRef}
            horizontal 
            showsHorizontalScrollIndicator={false} 
            contentContainerStyle={styles.worldRow}
          >
            {scenes.map((scene) => {
              const isEditing = editingSceneId === scene.id;
              return (
                <View key={scene.id} style={styles.worldButton}>
                  {isEditing ? (
                    <View style={{ gap: 8 }}>
                      <TextInput
                        style={[
                          styles.worldButtonText,
                          { backgroundColor: '#18214A', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
                        ]}
                        value={sceneNameDraft}
                        onChangeText={setSceneNameDraft}
                        placeholder="월드 이름 입력"
                        placeholderTextColor="#6F7CA3"
                        autoFocus
                      />
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Pressable
                          style={styles.btnSmallPrimary}
                          onPress={() => void saveSceneName(scene.id)}
                        >
                          <Text style={styles.btnSmallText}>저장</Text>
                        </Pressable>
                        <Pressable
                          style={styles.btnSmallSecondary}
                          onPress={() => setEditingSceneId(null)}
                        >
                          <Text style={styles.btnSmallText}>취소</Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <>
                      <Pressable onPress={() => navigation.navigate('MapEditor', { sceneId: scene.id })}>
                        <Text style={styles.worldButtonText}>{scene.name}</Text>
                        <Text style={{ color: '#98A4C6', fontSize: 12, marginTop: 6 }}>
                          클릭: 꾸미기 · 이름변경은 버튼 · 삭제는 길게 누르기
                        </Text>
                      </Pressable>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                        <Pressable
                          style={styles.btnSmallSecondary}
                          onPress={() => startEditSceneName(scene)}
                        >
                          <Text style={styles.btnSmallText}>이름</Text>
                        </Pressable>
                        <HoldToDeleteButton
                          label="휴지통"
                          onHoldComplete={() => void moveSceneToTrash(scene.id)}
                        />
                      </View>
                    </>
                  )}
                </View>
              );
            })}
            <Pressable style={styles.newWorldButton} onPress={() => void createNewScene()}>
              <Text style={styles.newWorldButtonText}>신규월드</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>

      {/* Trash modal */}
      {isTrashOpen && (
        <View style={styles.trashOverlay}>
          <View style={styles.trashModal}>
            <View style={styles.trashHeader}>
              <Text style={styles.title}>휴지통</Text>
              <Pressable style={styles.btnSecondary} onPress={() => setIsTrashOpen(false)}>
                <Text style={styles.btnText}>닫기</Text>
              </Pressable>
            </View>

            {trashWorlds.length === 0 ? (
              <Text style={styles.muted}>휴지통이 비어있습니다.</Text>
            ) : (
              <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 14 }}>
                {trashWorlds.map((w) => (
                  <View key={w.id} style={styles.trashItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: 'white', fontWeight: '900' }}>{w.scene?.name ?? '월드'}</Text>
                      <Text style={{ color: '#98A4C6', fontSize: 12, marginTop: 4 }}>
                        삭제됨: {new Date(w.deletedAt).toLocaleString()}
                      </Text>
                    </View>

                    <View style={{ gap: 8 }}>
                      <Pressable
                        style={styles.btnSmallPrimary}
                        onPress={() => void restoreTrashedWorld(w.id)}
                      >
                        <Text style={styles.btnSmallText}>복원</Text>
                      </Pressable>
                      <HoldToDeleteButton
                        label="영구삭제"
                        holdMs={650}
                        onHoldComplete={() => void permanentlyDeleteTrashedWorld(w.id)}
                      />
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#0B1020', gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  headerTitle: { color: 'white', fontSize: 20, fontWeight: '900' },
  
  mainLayout: { flex: 1, gap: 12 },
  
  // 상단 영역 (포탈 + 버튼)
  topRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 12,
  },
  
  // 왼쪽 패널
  leftPanel: {
    flex: 1,
    gap: 12,
  },
  
  // 포탈 섹션 (상단)
  portalSection: {
    flex: 1,
    borderWidth: 2,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
  },
  
  portalItem: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#101A35',
  },
  
  portalIcon: {
    fontSize: 32,
  },
  
  portalNameBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 8,
    padding: 10,
    backgroundColor: '#0B1020',
  },
  
  portalNameText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 16,
  },
  
  portalLocationText: {
    color: '#98A4C6',
    fontSize: 12,
    marginTop: 4,
  },
  
  portalInput: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 8,
    padding: 10,
    color: 'white',
    backgroundColor: '#0B1020',
    fontSize: 16,
  },
  
  // 월드 섹션 (하단 전체)
  worldSection: {
    borderWidth: 2,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    minHeight: 100,
  },
  
  worldRow: {
    gap: 10,
  },
  
  worldButton: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: '#101A35',
    minWidth: 250,
  },
  
  worldButtonText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 14,
  },
  
  newWorldButton: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: '#101A35',
  },
  
  newWorldButtonText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 14,
  },
  
  // 오른쪽 패널
  rightPanel: {
    width: 140,
    justifyContent: 'center',
    paddingBottom: 100,
  },
  
  rightBottom: {
    alignItems: 'flex-end',
  },
  
  createWorldButton: {
    borderWidth: 2,
    borderColor: '#4C6FFF',
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 24,
    backgroundColor: '#13224A',
  },
  
  createWorldButtonText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 16,
  },
  
  emptyText: {
    color: '#6F7CA3',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 20,
  },

  btnSmallPrimary: {
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
  },
  
  btnSmallSecondary: {
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
    overflow: 'hidden',
  },
  
  btnSmallText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 12,
  },

  holdGaugeTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: '#0B1020',
  },
  holdGaugeFill: {
    flex: 1,
    backgroundColor: '#FF5A7A',
    transformOrigin: 'left' as any,
  },
  
  btnSecondary: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnText: { color: 'white', fontWeight: '900', fontSize: 13 },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8', fontSize: 14 },

  trashOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  trashModal: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '80%',
    borderWidth: 2,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 12,
  },
  trashHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  trashItem: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#101A35',
  },
});
