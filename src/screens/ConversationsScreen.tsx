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

type Props = NativeStackScreenProps<RootStackParamList, 'Conversations'>;

function formatTime(ts: number) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d
    .getMinutes())
    .padStart(2, '0')}`;
}

export function ConversationsScreen({ navigation }: Props) {
  const { encountersById } = useUgcLibrary();
  const [isLoading, setIsLoading] = useState(true);
  const [items, setItems] = useState<ConversationMeta[]>([]);

  const refresh = async () => {
    setIsLoading(true);
    try {
      const metas = await listConversationMetas();
      setItems(metas);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const pretty = useMemo(() => {
    return items.map((m) => {
      const e = encountersById.get(m.encounterId);
      return {
        ...m,
        title: e?.title ?? m.encounterId,
        npcName: e?.npcName ?? 'NPC',
      };
    });
  }, [encountersById, items]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>Back</Text>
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
          <Text style={styles.btnText}>Clear All</Text>
        </Pressable>
        <Pressable style={styles.btnSecondary} onPress={() => void refresh()}>
          <Text style={styles.btnText}>Refresh</Text>
        </Pressable>
      </View>

      <Text style={styles.title}>Recent Conversations</Text>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>Loading...</Text>
        </View>
      ) : pretty.length === 0 ? (
        <Text style={styles.muted}>(none yet)</Text>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          {pretty.map((m) => (
            <View key={m.encounterId} style={styles.card}>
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
                    You: {m.lastPlayerText}
                  </Text>
                )}
              </View>

              <View style={{ gap: 10 }}>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() => navigation.navigate('Encounter', { encounterId: m.encounterId })}
                >
                  <Text style={styles.btnText}>Open</Text>
                </Pressable>
                <Pressable
                  style={styles.btnDanger}
                  onPress={() => {
                    void (async () => {
                      await clearConversation(m.encounterId);
                      await refresh();
                    })();
                  }}
                >
                  <Text style={styles.btnText}>Del</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      <Text style={styles.hint}>
        Tip: Encounter에서 대화를 하면 자동 저장되고 여기서 다시 열 수 있어요.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#0B1020', gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },

  headerRow: { flexDirection: 'row', gap: 10 },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8' },
  hint: { color: '#98A4C6', fontSize: 12 },

  card: {
    flexDirection: 'row',
    gap: 12,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
  },
  cardTitle: { color: 'white', fontWeight: '900' },
  cardMeta: { color: '#98A4C6', fontSize: 12, marginTop: 4 },
  preview: { color: '#D6E2FF', fontSize: 12, marginTop: 6 },

  btnPrimary: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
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
  btnDanger: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    backgroundColor: '#3A1630',
    borderWidth: 1,
    borderColor: '#6A2A68',
  },
  btnText: { color: 'white', fontWeight: '900' },
});
