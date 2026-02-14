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
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import {
  clearAllConversations,
  clearConversation,
  listConversationMetas,
  type ConversationMeta,
} from '../storage/conversationStorage';
import { ScreenTransition } from '../navigation/ScreenTransition';

type Props = NativeStackScreenProps<RootStackParamList, 'Conversations'>;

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

export function ConversationsScreen({ navigation, route }: Props) {
  const { bundle, encountersById } = useUgcLibrary();
  const filterEncounterId = (route.params as any)?.encounterId as string | undefined;
  const filterNpcId = (route.params as any)?.npcId as string | undefined;
  const [isLoading, setIsLoading] = useState(true);
  const [items, setItems] = useState<ConversationMeta[]>([]);
  const [isTransitionVisible, setIsTransitionVisible] = useState(false);

  useEffect(() => {
    setIsTransitionVisible(true);
  }, []);

  const refresh = async () => {
    setIsLoading(true);
    try {
      const metas = await listConversationMetas();
      const filtered = metas.filter((m) => {
        if (filterEncounterId && m.encounterId !== filterEncounterId) return false;
        if (filterNpcId && m.npcId !== filterNpcId) return false;
        return true;
      });
      setItems(filtered);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const npcNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of bundle?.npcs ?? []) {
      if (n?.id) map.set(n.id, n.name);
    }
    return map;
  }, [bundle?.npcs]);

  const pretty = useMemo(() => {
    return items.map((m) => {
      const e = encountersById.get(m.encounterId);
      return {
        ...m,
        title: e?.title ?? m.encounterId,
        npcName: (m.npcId ? npcNameById.get(m.npcId) : undefined) ?? e?.npcName ?? 'NPC',
      };
    });
  }, [encountersById, items, npcNameById]);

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
              await clearAllConversations();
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

      <Text style={styles.title}>{filterEncounterId || filterNpcId ? '이전 대화' : '최근 대화 기록'}</Text>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>로딩 중...</Text>
        </View>
      ) : pretty.length === 0 ? (
        <Text style={styles.muted}>(아직 대화 기록이 없습니다)</Text>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          {pretty.map((m) => (
            <View key={`${m.encounterId}:${m.npcId ?? ''}:${m.conversationId}`} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{m.title}</Text>
                <Text style={styles.cardMeta}>
                  {m.npcName} · {formatTime(m.savedAt)} · turns: {m.turnCount}
                </Text>
                {!!m.lastNpcText && (
                  <Text style={styles.preview} numberOfLines={2}>
                    NPC: {m.lastNpcText}
                  </Text>
                )}
                {!!m.lastPlayerText && (
                  <Text style={styles.preview} numberOfLines={2}>
                    나: {m.lastPlayerText}
                  </Text>
                )}
              </View>

              <View style={{ gap: 10 }}>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() =>
                    navigation.navigate('Encounter', {
                      encounterId: m.encounterId,
                      conversationId: m.conversationId,
                      conversationNpcId: m.npcId,
                      viewMode: 'history',
                    })
                  }
                >
                  <Text style={styles.btnText}>열기</Text>
                </Pressable>
                <Pressable
                  style={styles.btnDanger}
                  onPress={() => {
                    void (async () => {
                      await clearConversation(m.encounterId, m.npcId, m.conversationId);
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

      <Text style={styles.hint}>Tip: NPC에게 다시 말걸면 새 대화가 시작되고, 예전 대화는 여기서 확인해요.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: TILE, backgroundColor: '#070b16', gap: TILE },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },

  headerRow: { flexDirection: 'row', gap: TILE },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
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
