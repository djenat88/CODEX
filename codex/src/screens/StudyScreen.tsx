import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { getActiveUserId } from '../storage/userProfileStorage';
import { clearStudyNotes, deleteStudyNote, loadStudyNotes, type StudyNote } from '../storage/studyNotesStorage';
import { clearStudySelections, loadStudySelections, type StudySelection } from '../storage/studySelectionStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'Study'>;

export function StudyScreen({ navigation, route }: Props) {
  const [busy, setBusy] = useState(true);
  const [userId, setUserId] = useState<string>('local');
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [selections, setSelections] = useState<StudySelection[]>([]);
  const [confirmClearVisible, setConfirmClearVisible] = useState(false);

  const formatTs = (ts: number) => {
    try {
      return new Date(ts).toLocaleString('ko-KR', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return String(ts);
    }
  };

  const parseMessageId = (messageId: string): { encounterId?: string; conversationId?: string } => {
    const parts = (messageId ?? '').split(':').filter(Boolean);
    // Current format from Encounter: `${encounterId}:${conversationId}:${bubbleKey}`
    if (parts.length >= 3) {
      return { encounterId: parts[0], conversationId: parts[1] };
    }
    // Legacy/unknown
    if (parts.length === 2) {
      return { encounterId: parts[0], conversationId: 'legacy' };
    }
    return { encounterId: undefined, conversationId: undefined };
  };

  const reload = async () => {
    setBusy(true);
    try {
      const uid = await getActiveUserId();
      setUserId(uid);
      const list = await loadStudyNotes(uid);
      const sel = await loadStudySelections(uid);
      setNotes(list);
      setSelections(sel);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const runClear = async () => {
    setConfirmClearVisible(false);
    setBusy(true);
    try {
      // Clear both notes + selections so the Study screen is truly reset.
      await clearStudyNotes(userId);
      await clearStudySelections(userId);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, StudyNote[]>();
    for (const n of notes) {
      const key = n.dateKey;
      const arr = map.get(key) ?? [];
      arr.push(n);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [notes]);

  const selectionGroups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; title: string; subtitle: string; items: StudySelection[]; last: number }
    >();

    for (const s of selections) {
      const parsed = parseMessageId(s.messageId);
      const encounterId = s.encounterId || parsed.encounterId;
      const conversationId = parsed.conversationId;
      const key = `${encounterId || 'unknown'}:${conversationId || 'unknown'}`;

      const title = s.encounterTitle || (encounterId ? `인카운터 ${encounterId}` : '기타 인카운터');
      const bucket = map.get(key) ?? { key, title, subtitle: '', items: [], last: 0 };
      bucket.items.push(s);
      bucket.last = Math.max(bucket.last, s.messageCreatedAt || 0);
      map.set(key, bucket);
    }

    return Array.from(map.values())
      .map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) => a.messageCreatedAt - b.messageCreatedAt),
        subtitle: g.last ? `대화 ${formatTs(g.last)}` : '대화',
      }))
      .sort((a, b) => b.last - a.last);
  }, [selections]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          style={styles.backBtn}
          onPress={() => {
            navigation.goBack();
          }}
        >
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <Text style={styles.title}>Study</Text>
        <View style={styles.headerRight}>
          <Pressable style={styles.btn} onPress={() => void reload()}>
            <Text style={styles.btnText}>Reload</Text>
          </Pressable>
          <Pressable
            style={[styles.btn, styles.btnDanger]}
            onPress={() => {
              if (busy) return;
              setConfirmClearVisible(true);
            }}
          >
            <Text style={styles.btnText}>Clear</Text>
          </Pressable>
        </View>
      </View>

      <Modal
        visible={confirmClearVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmClearVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>모두 지울까요?</Text>
            <Text style={styles.modalBody}>스터디 노트와 선택한 단어 모음을 모두 삭제합니다.</Text>
            <View style={styles.modalRow}>
              <Pressable style={[styles.modalBtn, styles.modalBtnGhost]} onPress={() => setConfirmClearVisible(false)}>
                <Text style={styles.modalBtnGhostText}>취소</Text>
              </Pressable>
              <Pressable style={[styles.modalBtn, styles.modalBtnDanger]} onPress={() => void runClear()}>
                <Text style={styles.modalBtnText}>지우기</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {busy && (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>Loading…</Text>
        </View>
      )}

      {!busy && (
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          {selectionGroups.length > 0 && (
            <View style={styles.selectionBlock}>
              <Text style={styles.sectionTitle}>선택한 단어 모음</Text>
              {selectionGroups.map((group) => (
                <View key={group.key} style={styles.selectionGroup}>
                  <Text style={styles.selectionGroupTitle}>{group.title}</Text>
                  <Text style={styles.selectionGroupSubtitle}>{group.subtitle}</Text>
                  {group.items.map((s) => (
                    <View key={s.messageId} style={styles.selectionCard}>
                      <Text style={styles.itemExample}>{s.sourceText || '(no text)'}</Text>
                      <View style={styles.selectionTokens}>
                        {s.tokens.map((w, idx) => (
                          <View key={`${s.messageId}-tok-${idx}`} style={styles.selectionToken}>
                            <Text style={styles.selectionTokenText}>{w}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )}

          {grouped.length === 0 && <Text style={styles.muted}>저장된 공부 메모가 아직 없어요.</Text>}

          {grouped.map(([dateKey, list]) => (
            <View key={dateKey} style={styles.dayBlock}>
              <Text style={styles.dayTitle}>{dateKey}</Text>
              {list.map((n) => {
                const preview = n.sourceText.length > 80 ? `${n.sourceText.slice(0, 80)}…` : n.sourceText;
                const words = n.extract.words ?? [];
                const grammar = n.extract.grammar ?? [];
                return (
                  <View key={n.id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle}>{preview || '(no text)'}</Text>
                      <Pressable
                        style={styles.deleteBtn}
                        onPress={() =>
                          void (async () => {
                            await deleteStudyNote(userId, n.id);
                            await reload();
                          })()
                        }
                      >
                        <Text style={styles.deleteText}>X</Text>
                      </Pressable>
                    </View>

                    <View style={styles.section}>
                      <Text style={styles.sectionTitle}>[단어]</Text>
                      {words.length === 0 && <Text style={styles.mutedSmall}>—</Text>}
                      {words.map((it) => (
                        <View key={`w-${it.term}`} style={styles.item}>
                          <Text style={styles.itemTerm}>• {it.term}</Text>
                          <Text style={styles.itemMeta}>중요도 {it.importance}/5</Text>
                          {!!it.meaningKo && <Text style={styles.itemBody}>{it.meaningKo}</Text>}
                          {!!it.usageKo && <Text style={styles.itemBody}>{it.usageKo}</Text>}
                          {!!it.exampleEn && <Text style={styles.itemExample}>{it.exampleEn}</Text>}
                        </View>
                      ))}
                    </View>

                    <View style={styles.section}>
                      <Text style={styles.sectionTitle}>[문법/표현]</Text>
                      {grammar.length === 0 && <Text style={styles.mutedSmall}>—</Text>}
                      {grammar.map((it) => (
                        <View key={`g-${it.term}`} style={styles.item}>
                          <Text style={styles.itemTerm}>• {it.term}</Text>
                          <Text style={styles.itemMeta}>중요도 {it.importance}/5</Text>
                          {!!it.meaningKo && <Text style={styles.itemBody}>{it.meaningKo}</Text>}
                          {!!it.usageKo && <Text style={styles.itemBody}>{it.usageKo}</Text>}
                          {!!it.exampleEn && <Text style={styles.itemExample}>{it.exampleEn}</Text>}
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0B1020' },
  header: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#1E2A4F',
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
  },
  backText: { color: 'white', fontWeight: '900', fontSize: 12 },
  title: { color: 'white', fontWeight: '900', fontSize: 16 },
  headerRight: { flexDirection: 'row', gap: 8 },
  btn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#18214A',
  },
  btnDanger: { backgroundColor: '#231628' },
  btnText: { color: 'white', fontWeight: '900', fontSize: 12 },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    padding: 14,
    gap: 10,
  },
  modalTitle: { color: 'white', fontWeight: '900', fontSize: 15 },
  modalBody: { color: '#B7C0D8', fontWeight: '700', lineHeight: 18 },
  modalRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  modalBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#18214A',
  },
  modalBtnGhost: { backgroundColor: '#101A35' },
  modalBtnDanger: { backgroundColor: '#2B1422', borderColor: '#6A2A68' },
  modalBtnText: { color: 'white', fontWeight: '900', fontSize: 12 },
  modalBtnGhostText: { color: '#D6E2FF', fontWeight: '900', fontSize: 12 },

  body: { flex: 1 },
  bodyContent: { padding: 14, gap: 14 },

  center: { padding: 20, alignItems: 'center', justifyContent: 'center', gap: 10 },
  muted: { color: '#B7C0D8', fontWeight: '800' },
  mutedSmall: { color: '#98A4C6', fontSize: 12, fontWeight: '700' },

  dayBlock: { gap: 10 },
  dayTitle: { color: '#D6E2FF', fontWeight: '900', fontSize: 13 },

  card: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    borderRadius: 16,
    padding: 12,
    gap: 12,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardTitle: { flex: 1, color: 'white', fontWeight: '900', fontSize: 13, lineHeight: 18 },
  deleteBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#231628',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { color: '#FFB3C1', fontWeight: '900' },

  section: { gap: 8 },
  sectionTitle: { color: 'white', fontWeight: '900', fontSize: 13 },

  item: { gap: 4 },
  itemTerm: { color: '#D6E2FF', fontWeight: '900', fontSize: 13 },
  itemMeta: { color: '#98A4C6', fontWeight: '800', fontSize: 11 },
  itemBody: { color: 'white', fontSize: 12, lineHeight: 16 },
  itemExample: { color: '#B7C0D8', fontSize: 12, lineHeight: 16, fontStyle: 'italic' },
  selectionBlock: { gap: 10 },
  selectionGroup: { gap: 8 },
  selectionGroupTitle: { color: '#8AA0FF', fontWeight: '900', fontSize: 12 },
  selectionGroupSubtitle: { color: '#98A4C6', fontWeight: '800', fontSize: 11, marginTop: -4 },
  selectionCard: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  selectionTokens: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectionToken: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#0E1630',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  selectionTokenText: { color: '#E6EAF5', fontWeight: '900', fontSize: 12 },
});
