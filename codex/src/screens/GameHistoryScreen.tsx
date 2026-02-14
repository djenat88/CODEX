import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import {
  clearScenarioRecords,
  listScenarioRecords,
  removeScenarioRecord,
  type GameScenarioRecord,
} from '../storage/gameScenarioStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'GameHistory'>;

// ===== PIXEL RULE =====
const TILE = 16;
const SCALE = 2;
const PX = TILE * SCALE;

function formatTime(ts: number) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d
    .getMinutes())
    .padStart(2, '0')}`;
}

export function GameHistoryScreen({ navigation }: Props) {
  const [isLoading, setIsLoading] = useState(true);
  const [items, setItems] = useState<GameScenarioRecord[]>([]);

  const refresh = async () => {
    setIsLoading(true);
    try {
      const list = await listScenarioRecords();
      setItems(list);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const pretty = useMemo(() => items, [items]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>뒤로</Text>
        </Pressable>
        <Pressable
          style={styles.btnDanger}
          onPress={() => {
            void (async () => {
              await clearScenarioRecords();
              await refresh();
            })();
          }}
        >
          <Text style={styles.btnText}>모두 삭제</Text>
        </Pressable>
        <Pressable style={styles.btnSecondary} onPress={() => void refresh()}>
          <Text style={styles.btnText}>새로고침</Text>
        </Pressable>
      </View>

      <Text style={styles.title}>게임 기록</Text>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>로딩 중...</Text>
        </View>
      ) : pretty.length === 0 ? (
        <Text style={styles.muted}>(아직 기록이 없습니다)</Text>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          {pretty.map((m) => (
            <View key={m.id} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{m.title}</Text>
                <Text style={styles.cardMeta}>
                  {m.npcName} · {m.npcRole} · {formatTime(m.createdAt)}
                </Text>
                <Text style={styles.preview} numberOfLines={2}>
                  주제: {m.topic}
                </Text>
              </View>

              <View style={{ gap: 10 }}>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() =>
                    navigation.replace('Game', {
                      startSceneId: m.sceneId,
                      startX: m.startX,
                      startY: m.startY,
                    })
                  }
                >
                  <Text style={styles.btnText}>시작</Text>
                </Pressable>
                <Pressable
                  style={styles.btnDanger}
                  onPress={() => {
                    void (async () => {
                      await removeScenarioRecord(m.id);
                      await refresh();
                    })();
                  }}
                >
                  <Text style={styles.btnText}>삭제</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      <Text style={styles.hint}>Tip: AI로 만든 상황이 자동 저장됩니다.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: TILE, backgroundColor: '#070b16', gap: TILE },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },

  headerRow: { flexDirection: 'row', gap: TILE },
  title: { color: 'white', fontSize: TILE + 2, fontWeight: '900', letterSpacing: 1 },
  muted: { color: '#B7C0D8' },
  hint: { color: '#98A4C6', fontSize: 12 },

  card: {
    flexDirection: 'row',
    gap: TILE,
    borderWidth: 2,
    borderColor: '#2d3b59',
    borderRadius: 0,
    padding: TILE,
    backgroundColor: '#0f1a33',
  },
  cardTitle: { color: 'white', fontWeight: '900' },
  cardMeta: { color: '#98A4C6', fontSize: 12, marginTop: 4 },
  preview: { color: '#D6E2FF', fontSize: 12, marginTop: 6 },

  btnPrimary: {
    borderRadius: 0,
    paddingVertical: TILE,
    paddingHorizontal: TILE,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
    borderWidth: 2,
    borderColor: '#9fb7ff',
  },
  btnSecondary: {
    borderRadius: 0,
    paddingVertical: TILE,
    paddingHorizontal: TILE,
    alignItems: 'center',
    backgroundColor: '#101A35',
    borderWidth: 2,
    borderColor: '#2A3C68',
  },
  btnDanger: {
    borderRadius: 0,
    paddingVertical: TILE,
    paddingHorizontal: TILE,
    alignItems: 'center',
    backgroundColor: '#3A1630',
    borderWidth: 2,
    borderColor: '#6A2A68',
  },
  btnText: { color: 'white', fontWeight: '900' },
});
