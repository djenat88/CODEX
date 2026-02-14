import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DotArtView } from '../components/DotArtView';
import type { RootStackParamList } from '../navigation/types';
import {
  buildPlayerCharacterPixels,
  DEFAULT_PLAYER_CHARACTER,
  loadPlayerCharacter,
  PLAYER_CHARACTER_SIZE,
  PLAYER_COLOR_OPTIONS,
  type PlayerCharacterData,
  savePlayerCharacter,
} from '../storage/playerCharacterStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'CharacterCreator'>;

const ORDER: Array<keyof PlayerCharacterData> = ['hair', 'skin', 'shirt', 'pants', 'shoes', 'eyes'];

const LABELS: Record<keyof PlayerCharacterData, string> = {
  hair: '머리',
  skin: '피부',
  shirt: '상의',
  pants: '하의',
  shoes: '신발',
  eyes: '눈',
};

function buildPalette(data: PlayerCharacterData): readonly string[] {
  return ['#141414', data.hair, data.skin, data.shirt, data.pants, data.shoes, data.eyes];
}

export function CharacterCreatorScreen({ navigation }: Props) {
  const [character, setCharacter] = useState<PlayerCharacterData>(DEFAULT_PLAYER_CHARACTER);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const saved = await loadPlayerCharacter();
      if (!mounted) return;
      setCharacter(saved);
      setIsDirty(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const pixels = useMemo(() => buildPlayerCharacterPixels(PLAYER_CHARACTER_SIZE), []);
  const palette = useMemo(() => buildPalette(character), [character]);

  const updatePart = useCallback((key: keyof PlayerCharacterData, color: string) => {
    setCharacter((prev) => {
      if (prev[key] === color) return prev;
      setIsDirty(true);
      return { ...prev, [key]: color };
    });
  }, []);

  const randomize = useCallback(() => {
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
    setCharacter({
      hair: pick(PLAYER_COLOR_OPTIONS.hair),
      skin: pick(PLAYER_COLOR_OPTIONS.skin),
      shirt: pick(PLAYER_COLOR_OPTIONS.shirt),
      pants: pick(PLAYER_COLOR_OPTIONS.pants),
      shoes: pick(PLAYER_COLOR_OPTIONS.shoes),
      eyes: pick(PLAYER_COLOR_OPTIONS.eyes),
    });
    setIsDirty(true);
  }, []);

  const resetDefault = useCallback(() => {
    setCharacter(DEFAULT_PLAYER_CHARACTER);
    setIsDirty(true);
  }, []);

  const save = useCallback(async () => {
    await savePlayerCharacter(character);
    setIsDirty(false);
    navigation.goBack();
  }, [character, navigation]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.headerCard}>
        <Text style={styles.title}>캐릭터 생성</Text>
        <View style={[styles.statusPill, isDirty ? styles.statusPillDirty : styles.statusPillSaved]}>
          <Text style={styles.statusText}>{isDirty ? '변경됨' : '저장됨'}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.previewCard}>
          <Text style={styles.previewTitle}>미리보기</Text>
          <View style={styles.previewInnerFrame}>
            <DotArtView
              pixels={pixels}
              size={PLAYER_CHARACTER_SIZE}
              pixelSize={10}
              colors={palette}
              backgroundColor="#0A1531"
            />
          </View>
          <Text style={styles.previewHint}>게임 화면에 바로 반영돼요</Text>
        </View>

        {ORDER.map((part) => (
          <View key={part} style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>{LABELS[part]}</Text>
              <View style={[styles.currentColorDot, { backgroundColor: character[part] }]} />
            </View>

            <View style={styles.swatchRow}>
              {PLAYER_COLOR_OPTIONS[part].map((color) => (
                <Pressable
                  key={`${part}-${color}`}
                  style={[
                    styles.swatch,
                    { backgroundColor: color },
                    character[part] === color && styles.swatchActive,
                  ]}
                  onPress={() => updatePart(part, color)}
                />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.bottomActionBar}>
        <Pressable style={styles.secondaryBtn} onPress={randomize}>
          <Text style={styles.btnText}>랜덤</Text>
        </Pressable>
        <Pressable style={styles.secondaryBtn} onPress={resetDefault}>
          <Text style={styles.btnText}>기본값</Text>
        </Pressable>
        <Pressable
          style={[styles.primaryBtn, !isDirty && styles.btnDisabled]}
          disabled={!isDirty}
          onPress={() => void save()}
        >
          <Text style={styles.btnText}>저장</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050913' },

  headerCard: {
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1F2D57',
    backgroundColor: '#0B132B',
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: '#EAF1FF', fontSize: 18, fontWeight: '900' },

  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  statusPillDirty: {
    backgroundColor: '#3E2B12',
    borderColor: '#FFB457',
  },
  statusPillSaved: {
    backgroundColor: '#102D21',
    borderColor: '#38D996',
  },
  statusText: {
    color: '#F4F8FF',
    fontSize: 11,
    fontWeight: '800',
  },

  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 14, paddingBottom: 110, gap: 10 },

  previewCard: {
    marginTop: 2,
    alignItems: 'center',
    backgroundColor: '#0B132B',
    borderWidth: 1,
    borderColor: '#22356B',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 8,
  },
  previewTitle: {
    color: '#DDE8FF',
    fontSize: 13,
    fontWeight: '800',
    alignSelf: 'flex-start',
    marginLeft: 2,
  },
  previewInnerFrame: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2E4687',
    backgroundColor: '#0A1531',
    padding: 12,
  },
  previewHint: {
    color: '#92A4D8',
    fontSize: 11,
    fontWeight: '700',
  },

  sectionCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1D2E5C',
    backgroundColor: '#0A1227',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: { color: '#D9E5FF', fontSize: 13, fontWeight: '900' },
  currentColorDot: {
    width: 16,
    height: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#AFC3FF',
  },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 2.5,
    borderColor: '#0B132B',
  },
  swatchActive: {
    borderColor: '#F8FBFF',
    transform: [{ scale: 1.06 }],
  },

  bottomActionBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#23396F',
    backgroundColor: '#0A1227',
    padding: 8,
  },
  primaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3D56B8',
    borderRadius: 10,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#5E7DFF',
  },
  secondaryBtn: {
    minWidth: 76,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#162447',
    borderRadius: 10,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#2E4A91',
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: 'white', fontWeight: '800' },
});
