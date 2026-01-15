import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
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

type Props = NativeStackScreenProps<RootStackParamList, 'Editor'>;

export function EditorScreen({ navigation }: Props) {
  const { bundle, isLoading, error, updateEncounter, resetDefault } = useUgcLibrary();
  const encounters = bundle?.encounters ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(encounters[0]?.id ?? null);
  const selected = useMemo(
    () => encounters.find((e) => e.id === selectedId) ?? null,
    [encounters, selectedId]
  );

  const [draft, setDraft] = useState<EncounterDialog | null>(null);

  const effective = draft ?? selected;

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
        <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('MapEditor')}>
          <Text style={styles.btnText}>Map Editor</Text>
        </Pressable>
        <Pressable style={styles.btnSecondary} onPress={() => navigation.navigate('Conversations')}>
          <Text style={styles.btnText}>History</Text>
        </Pressable>
        <Pressable style={styles.btnSecondary} onPress={() => void resetDefault()}>
          <Text style={styles.btnText}>Reset</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <View style={styles.listPanel}>
          <Text style={styles.panelTitle}>Encounters</Text>
          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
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
              <Text style={styles.btnText}>Play Test</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.editorPanel}>
          <Text style={styles.panelTitle}>Edit</Text>

          {!effective ? (
            <Text style={styles.muted}>(select an encounter)</Text>
          ) : (
            <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 28 }}>
              <Field
                label="Title"
                value={draft?.title ?? effective.title}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), title: v }))}
              />
              <Field
                label="NPC Name"
                value={draft?.npcName ?? effective.npcName}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), npcName: v }))}
              />
              <Field
                label="Topic"
                value={draft?.topic ?? effective.topic}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), topic: v }))}
              />
              <Field
                label="Opening Line"
                value={draft?.openingLine ?? effective.openingLine}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), openingLine: v }))}
                multiline
              />
              <Field
                label="NPC Persona (for AI)"
                value={draft?.npcPersona ?? effective.npcPersona}
                onChange={(v) => setDraft((d) => ({ ...(d ?? effective), npcPersona: v }))}
                multiline
              />

              <Pressable style={styles.btnPrimary} onPress={() => void save()}>
                <Text style={styles.btnText}>Save</Text>
              </Pressable>

              <Text style={styles.muted}>
                MVP: visual props는 default로 고정(추후 에디터 확장)
              </Text>
            </ScrollView>
          )}
        </View>
      </View>
    </View>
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
  headerRow: { flexDirection: 'row', gap: 10 },
  body: { flex: 1, flexDirection: 'row', gap: 12 },

  listPanel: {
    width: 260,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },
  editorPanel: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#223055',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#0E1630',
    gap: 10,
  },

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
