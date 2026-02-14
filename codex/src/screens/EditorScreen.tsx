import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import type { EncounterDialog } from '../types/ugc';
import { ScreenTransition } from '../navigation/ScreenTransition';

type Props = NativeStackScreenProps<RootStackParamList, 'Editor'>;

export function EditorScreen({ navigation, route }: Props) {
  const { bundle, isLoading, error, updateEncounter, resetDefault } = useUgcLibrary();
  const encounters = bundle?.encounters ?? [];
  const scrollViewRef = useRef<ScrollView>(null);
  const [isTransitionVisible, setIsTransitionVisible] = useState(false);

  useEffect(() => {
    setIsTransitionVisible(true);
  }, []);

  const [selectedId, setSelectedId] = useState<string | null>(encounters[0]?.id ?? null);
  const selected = useMemo(
    () => encounters.find((e) => e.id === selectedId) ?? null,
    [encounters, selectedId]
  );

  const [draft, setDraft] = useState<EncounterDialog | null>(null);

  const effective = draft ?? selected;

  useEffect(() => {
    const requestedId = route.params?.selectedEncounterId;
    if (!requestedId) return;
    if (requestedId === selectedId) return;
    const match = encounters.find((e) => e.id === requestedId);
    if (!match) return;
    setSelectedId(requestedId);
    setDraft({ ...match });
  }, [encounters, route.params?.selectedEncounterId, selectedId]);

  const select = (e: EncounterDialog) => {
    setSelectedId(e.id);
    setDraft({ ...e });
  };

  const save = async () => {
    if (!draft) return;
    await updateEncounter(draft);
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
        <Pressable style={styles.btn} onPress={() => void resetDefault()}>
          <Text style={styles.btnText}>기본값으로 초기화</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScreenTransition isVisible={isTransitionVisible}>
      <View style={styles.container}>
      <View 
        style={styles.headerWrapper}
        {...(Platform.OS === 'web' ? {
          // @ts-ignore - Web-only prop
          onWheel: (e: any) => {
            const scrollAmount = e.deltaY;
            scrollViewRef.current?.scrollTo({
              x: ((scrollViewRef.current as any)?.contentOffset?.x || 0) + scrollAmount,
              animated: false,
            });
          },
        } : {})}
      >
        <ScrollView 
          ref={scrollViewRef}
          horizontal 
          showsHorizontalScrollIndicator={false} 
          contentContainerStyle={styles.headerRow}
        >
          <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
            <Text style={styles.btnText}>뒤로</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('MapEditor')}>
            <Text style={styles.btnText}>맵 에디터</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('Dimension')}>
            <Text style={styles.btnText}>차원</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('Conversations')}>
            <Text style={styles.btnText}>대화 기록</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('GameHistory')}>
            <Text style={styles.btnText}>게임 기록</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('AiBuilder')}>
            <Text style={styles.btnText}>AI 생성</Text>
          </Pressable>
          <Pressable style={styles.btnSecondary} onPress={() => void resetDefault()}>
            <Text style={styles.btnText}>초기화</Text>
          </Pressable>
        </ScrollView>
      </View>

      <View style={[styles.body, Platform.OS === 'web' && styles.bodyWeb]}>
        <View style={[styles.listPanel, Platform.OS === 'web' && styles.listPanelWeb]}>
          <Text style={styles.panelTitle}>인카운터</Text>
          <ScrollView style={styles.listScroll} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {encounters.map((e) => {
              const active = e.id === selectedId;
              return (
                <Pressable
                  key={e.id}
                  style={[styles.listItem, active && styles.listItemActive]}
                  onPress={() => select(e)}
                >
                  <Text style={styles.listTitle}>{e.title}</Text>
                  <Text style={styles.listMeta}>{e.id}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {selectedId && (
            <Pressable
              style={styles.btn}
              onPress={() => navigation.navigate('Encounter', { encounterId: selectedId })}
            >
              <Text style={styles.btnText}>테스트 플레이</Text>
            </Pressable>
          )}
        </View>

        <View style={[styles.editorPanel, Platform.OS === 'web' && styles.editorPanelWeb]}>
          <Text style={styles.panelTitle}>편집</Text>

          {!effective ? (
            <Text style={styles.muted}>(인카운터를 선택하세요)</Text>
          ) : (
            <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 28 }}>
              <Field
                label="제목"
                value={draft?.title ?? effective.title}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), title: v }))}
              />
              <Field
                label="NPC 이름"
                value={draft?.npcName ?? effective.npcName}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), npcName: v }))}
              />
              <Field
                label="주제"
                value={draft?.topic ?? effective.topic}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), topic: v }))}
              />
              <Field
                label="시작 대사 (Opening Line)"
                value={draft?.openingLine ?? effective.openingLine}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), openingLine: v }))}
                multiline
              />
              <Field
                label="NPC 설정 (AI용)"
                value={draft?.npcPersona ?? effective.npcPersona}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), npcPersona: v }))}
                multiline
              />

              <Pressable style={styles.btnPrimary} onPress={() => void save()}>
                <Text style={styles.btnText}>저장</Text>
              </Pressable>

              <Text style={styles.muted}>
                참고: 비주얼 요소는 기본값 사용 (향후 확장 예정)
              </Text>
            </ScrollView>
          )}
        </View>
      </View>
    </View>
    </ScreenTransition>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        style={[styles.input, multiline && styles.inputMultiline]}
        placeholderTextColor="#6F7CA3"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#0B1020', gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  headerWrapper: { height: 48 },
  headerRow: { gap: 10, alignItems: 'center' },
  body: { flex: 1, flexDirection: 'row', gap: 12 },
  bodyWeb: { flexDirection: 'column', alignItems: 'stretch', minHeight: 0 },

  listPanel: {
    width: 320,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  listPanelWeb: { flex: 1, minHeight: 300, width: '100%' },
  listScroll: { flex: 1 },
  editorPanel: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  editorPanelWeb: { flex: 2, minWidth: 0, width: '100%' },

  panelTitle: { color: 'white', fontWeight: '900', fontSize: 16 },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8' },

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

  fieldLabel: { color: '#7FA0FF', fontWeight: '800', fontSize: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    padding: 10,
    color: 'white',
    backgroundColor: '#0B1020',
  },
  inputMultiline: { minHeight: 90, textAlignVertical: 'top' },

  btnPrimary: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
  },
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
});
