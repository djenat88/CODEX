import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { usePttRecorder } from '../hooks/usePttRecorder';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { transcribeAudio } from '../services/openai/whisper';
import { generateScenarioFromPrompt } from '../services/openai/scenarioGenerator';
import { generateNpcPortraitImage } from '../services/openai/portraitImage';
import { generateAutoMapTiles, generateBuildingInteriors, inferAutoMapTheme } from '../services/map/autoMap';
import type { EncounterDialog, UgcBundle, UgcMap, UgcNpc, UgcScene } from '../types/ugc';
import { makeId } from '../utils/id';
import { addScenarioRecord } from '../storage/gameScenarioStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'AiBuilder'>;

export function AiBuilderScreen({ navigation }: Props) {
  const { bundle, isLoading, error, saveBundle } = useUgcLibrary();
  const recorder = usePttRecorder();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [appliedSceneId, setAppliedSceneId] = useState<string | null>(null);
  const [appliedSpawn, setAppliedSpawn] = useState<{ x: number; y: number } | null>(null);
  const [autoDecorate, setAutoDecorate] = useState(true);
  const [lastTheme, setLastTheme] = useState<string | null>(null);

  const canStart = input.trim().length > 0 && !busy;

  const statusText = useMemo(() => {
    if (busy) return 'AI 생성 중...';
    if (recorder.state === 'RECORDING') return '녹음 중...';
    if (recorder.state === 'REQUESTING_PERMISSION') return '마이크 권한 요청 중...';
    return '';
  }, [busy, recorder.state]);

  const inferredTheme = useMemo(() => {
    if (!input.trim()) return null;
    return inferAutoMapTheme(input.trim());
  }, [input]);

  const handleToggleRecord = async () => {
    setLocalError(null);
    recorder.resetError();
    try {
      if (recorder.state === 'RECORDING') {
        const audio = await recorder.stop();
        const transcript = await transcribeAudio(audio.sttKey ?? audio.uri, { language: 'auto' });
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      } else {
        await recorder.start();
      }
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  };

  const buildTiles = (width: number, height: number) => {
    const tiles: number[] = new Array(width * height).fill(0);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const isBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
        if (isBorder) tiles[y * width + x] = 1;
      }
    }
    return tiles;
  };

  const isWalkableTile = (tileId: number) => tileId !== 1 && tileId !== 2;

  const findNearestWalkable = (startX: number, startY: number, tiles: number[], width: number, height: number) => {
    const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
    if (inBounds(startX, startY) && isWalkableTile(tiles[startY * width + startX] ?? 0)) {
      return { x: startX, y: startY };
    }
    for (let r = 1; r <= Math.max(width, height); r += 1) {
      for (let dy = -r; dy <= r; dy += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          const x = startX + dx;
          const y = startY + dy;
          if (!inBounds(x, y)) continue;
          const tileId = tiles[y * width + x] ?? 0;
          if (isWalkableTile(tileId)) return { x, y };
        }
      }
    }
    return { x: startX, y: startY };
  };

  const startGamePlay = async () => {
    if (!bundle) return;
    setLocalError(null);
    if (!input.trim()) {
      setLocalError('상황 설명을 입력해 주세요.');
      return;
    }
    setBusy(true);

    try {
      const draft = await generateScenarioFromPrompt(input.trim());

      const mapId = makeId('map');
      const sceneId = makeId('scene');
      const encounterId = makeId('encounter');
      const npcId = makeId('npc');

      const mapWidth = draft.mapWidth;
      const mapHeight = draft.mapHeight;

      // ── sceneType 보정: 맵이 충분히 크면 OVERWORLD로 강제 (건물+실내 자동 생성) ──
      // AI가 INDOOR를 반환해도 20x16 이상이면 야외 맵으로 취급
      if (draft.sceneType !== 'OVERWORLD' && mapWidth >= 20 && mapHeight >= 16) {
        console.log(`[AiBuilder] sceneType 보정: ${draft.sceneType} → OVERWORLD (맵 ${mapWidth}x${mapHeight})`);
        draft.sceneType = 'OVERWORLD';
      }

      const autoMap = autoDecorate
        ? generateAutoMapTiles({
            width: mapWidth,
            height: mapHeight,
            sceneType: draft.sceneType,
            topicText: `${draft.title} ${draft.topic} ${input}`,
            themeOverride: draft.mapTheme,
            mapNotes: draft.mapNotes,
          })
        : null;

      if (autoMap) setLastTheme(autoMap.theme);

      const map: UgcMap = {
        id: mapId,
        name: draft.mapName,
        width: mapWidth,
        height: mapHeight,
        tiles: autoMap?.tiles ?? buildTiles(mapWidth, mapHeight),
      };

      const scene: UgcScene = {
        id: sceneId,
        name: draft.sceneName,
        type: draft.sceneType,
        mapId,
      };

      const portraitImageUri = await generateNpcPortraitImage({
        npcName: draft.npcName,
        npcRole: draft.npcRole,
        npcPersona: draft.npcPersona,
        topic: draft.topic,
      });

      const encounter: EncounterDialog = {
        id: encounterId,
        title: draft.title,
        language: 'en',
        topic: draft.topic,
        openingLine: draft.openingLine,
        npcName: draft.npcName,
        npcPersona: draft.npcPersona,
        portraitImageUri: portraitImageUri ?? undefined,
        visualProps: draft.visualProps,
      };

      const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
      const centerX = clamp(Math.floor(mapWidth / 2), 1, mapWidth - 2);
      const centerY = clamp(Math.floor(mapHeight / 2), 1, mapHeight - 2);
      const npcXRaw = draft.npcX && draft.npcX > 0 && draft.npcX < mapWidth - 1 ? draft.npcX : centerX;
      const npcYRaw = draft.npcY && draft.npcY > 0 && draft.npcY < mapHeight - 1 ? draft.npcY : centerY;
      const npcPos = findNearestWalkable(npcXRaw, npcYRaw, map.tiles, mapWidth, mapHeight);

      const npc: UgcNpc = {
        id: npcId,
        name: draft.npcName,
        role: draft.npcRole,
        sceneId,
        x: npcPos.x,
        y: npcPos.y,
        encounterId,
      };

      const spawnRaw = { x: clamp(npcPos.x, 1, mapWidth - 2), y: clamp(npcPos.y + 1, 1, mapHeight - 2) };
      const spawn = findNearestWalkable(spawnRaw.x, spawnRaw.y, map.tiles, mapWidth, mapHeight);

      // ── 야외 맵이면 건물 실내 자동 생성 ──
      const interiors =
        draft.sceneType === 'OVERWORLD'
          ? generateBuildingInteriors({
              overworldSceneId: sceneId,
              tiles: map.tiles,
              mapWidth,
              mapHeight,
              idPrefix: mapId,
            })
          : null;

      console.log('[AiBuilder] sceneType:', draft.sceneType, 'theme:', autoMap?.theme);
      console.log('[AiBuilder] interiors:', interiors ? {
        maps: interiors.maps.length,
        scenes: interiors.scenes.length,
        portals: interiors.portals.length,
        npcs: interiors.npcs.length,
      } : 'null (not OVERWORLD)');
      if (interiors?.portals?.length) {
        interiors.portals.forEach(p => console.log('[AiBuilder] portal:', p.id, p.fromSceneId, '→', p.toSceneId, `(${p.fromX},${p.fromY}) → (${p.toX},${p.toY})`));
      }

      const next: UgcBundle = {
        ...bundle,
        maps: [...bundle.maps, map, ...(interiors?.maps ?? [])],
        scenes: [...bundle.scenes, scene, ...(interiors?.scenes ?? [])],
        npcs: [...bundle.npcs, npc, ...(interiors?.npcs ?? [])],
        encounters: [...bundle.encounters, encounter, ...(interiors?.encounters ?? [])],
        portals: [...(bundle.portals ?? []), ...(interiors?.portals ?? [])],
      };

      await saveBundle(next);
      await addScenarioRecord({
        id: encounterId,
        title: draft.title,
        topic: draft.topic,
        npcName: draft.npcName,
        npcRole: draft.npcRole,
        sceneId,
        encounterId,
        startX: spawn.x,
        startY: spawn.y,
        createdAt: Date.now(),
      });
      setAppliedSceneId(sceneId);
      setAppliedSpawn(spawn);
      navigation.replace('Game', { startSceneId: sceneId, startX: spawn.x, startY: spawn.y });
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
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
      <View style={styles.headerRow}>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>뒤로</Text>
        </Pressable>
        <Text style={styles.headerTitle}>AI 상황 생성</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionTitle}>상황 설명</Text>
        <TextInput
          style={[styles.input, styles.inputMultiline]}
          value={input}
          onChangeText={setInput}
          placeholder="예: 화장실이 급해서 길을 묻는 상황"
          placeholderTextColor="#6F7CA3"
          multiline
        />

        <View style={styles.previewCard}>
          <Text style={styles.sectionTitle}>AI 맵 자동 꾸미기</Text>
          <Text style={styles.previewLine}>상태: {autoDecorate ? 'ON' : 'OFF'}</Text>
          {!!inferredTheme && <Text style={styles.previewLine}>예상 테마: {inferredTheme}</Text>}
          {!!lastTheme && <Text style={styles.previewLine}>최근 생성 테마: {lastTheme}</Text>}
          <Pressable
            style={[styles.btn, !autoDecorate && styles.btnDanger]}
            onPress={() => setAutoDecorate((v) => !v)}
          >
            <Text style={styles.btnText}>{autoDecorate ? '자동 꾸미기 끄기' : '자동 꾸미기 켜기'}</Text>
          </Pressable>
        </View>

        <View style={styles.row}>
          <Pressable
            style={[styles.btn, recorder.state === 'RECORDING' && styles.btnDanger]}
            onPress={() => void handleToggleRecord()}
          >
            <Text style={styles.btnText}>
              {recorder.state === 'RECORDING' ? '녹음 중지' : '음성 입력'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.btnPrimary, !canStart && styles.btnDisabled]}
            onPress={() => void startGamePlay()}
            disabled={!canStart}
          >
            <Text style={styles.btnText}>{busy ? '생성 중...' : '게임플레이 시작'}</Text>
          </Pressable>
        </View>

        {(statusText || recorder.error || localError) && (
          <View style={styles.notice}>
            {!!statusText && <Text style={styles.noticeText}>{statusText}</Text>}
            {!!recorder.error && <Text style={styles.errorText}>{recorder.error}</Text>}
            {!!localError && <Text style={styles.errorText}>{localError}</Text>}
          </View>
        )}

        {!!appliedSceneId && !!appliedSpawn && (
          <Text style={styles.mutedSmall}>새 시나리오로 게임을 시작했습니다.</Text>
        )}

        {Platform.OS === 'web' && (
          <Text style={styles.mutedSmall}>
            웹에서는 프록시 서버가 필요합니다. (npm run proxy)
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#0B1020' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  headerTitle: { color: 'white', fontSize: 18, fontWeight: '900' },
  content: { paddingBottom: 28, gap: 12 },
  sectionTitle: { color: '#7FA0FF', fontWeight: '800', fontSize: 12 },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8' },
  mutedSmall: { color: '#8EA0C8', fontSize: 12 },

  input: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 12,
    color: 'white',
    backgroundColor: '#0B1020',
  },
  inputMultiline: { minHeight: 120, textAlignVertical: 'top' },

  row: { flexDirection: 'row', gap: 10 },
  btnPrimary: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
  },
  btn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#13224A',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnSecondary: {
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 1,
    borderColor: '#2A3C68',
  },
  btnDanger: { backgroundColor: '#8C2433', borderColor: '#8C2433' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: 'white', fontWeight: '900' },

  notice: {
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#0E1630',
    gap: 6,
  },
  noticeText: { color: '#B7C0D8', fontSize: 12 },
  errorText: { color: '#FF7A7A', fontSize: 12 },

  previewCard: {
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  previewLine: { color: 'white', fontSize: 13 },
});
