import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Linking } from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { useUgcLibrary } from '../hooks/useUgcLibrary';
import { usePttRecorder } from '../hooks/usePttRecorder';
import { useTurnConversation } from '../hooks/useTurnConversation';
import { TurnCardView } from '../components/TurnCardView';
import { VisualPropsView } from '../components/VisualPropsView';
import type { EncounterDialog } from '../types/ugc';
import { clearConversation, loadConversation, saveConversation } from '../storage/conversationStorage';

type Props = NativeStackScreenProps<RootStackParamList, 'Encounter'>;

export function EncounterScreen({ navigation, route }: Props) {
  const { encounterId } = route.params;
  const { bundle, isLoading, error, encountersById } = useUgcLibrary();

  const encounter = useMemo(() => encountersById.get(encounterId), [encountersById, encounterId]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.muted}>Loading...</Text>
      </View>
    );
  }

  if (!bundle || error) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Failed to load</Text>
        <Text style={styles.muted}>{error ?? 'Unknown error'}</Text>
        <Pressable style={styles.btn} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  if (!encounter) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Encounter not found</Text>
        <Text style={styles.muted}>id: {encounterId}</Text>
        <Pressable style={styles.btn} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  return <EncounterScreenInner navigation={navigation} encounter={encounter} />;
}

function EncounterScreenInner({
  navigation,
  encounter,
}: {
  navigation: Props['navigation'];
  encounter: EncounterDialog;
}) {
  const recorder = usePttRecorder();
  const [hasHydrated, setHasHydrated] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const convo = useTurnConversation(encounter, {
    onUpdate: (snapshot) => {
      if (!hasHydrated) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void saveConversation(encounter.id, snapshot);
      }, 250);
    },
  });
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const saved = await loadConversation(encounter.id);
      if (!mounted) return;
      if (saved) {
        convo.hydrate({ turns: saved.turns, tutorCards: saved.tutorCards });
      }
      setHasHydrated(true);
    })().catch(() => {
      setHasHydrated(true);
    });
    return () => {
      mounted = false;
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [convo, encounter.id]);

  const micDisabled =
    convo.isLocked ||
    recorder.state === 'STOPPING' ||
    recorder.state === 'REQUESTING_PERMISSION';

  const onPressIn = async () => {
    if (micDisabled) return;
    setLocalError(null);
    try {
      await recorder.start();
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  };

  const onPressOut = async () => {
    if (recorder.state !== 'RECORDING') return;
    try {
      const uri = await recorder.stop();
      await convo.processPlayerAudio(uri);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  };

  const tutor = convo.tutorCards[convo.tutorCards.length - 1];
  const combinedError = localError ?? recorder.error;
  const isPermissionError = (combinedError ?? '').toLowerCase().includes('permission');

  const screenWidth = Dimensions.get('window').width;
  // Fixed 3:4 aspect ratio game screen (like Pokemon/classic Game Boy)
  const gameScreenWidth = screenWidth;
  const gameScreenHeight = screenWidth * (4 / 3);

  return (
    <View style={styles.container}>
      {/* Fixed-ratio game screen - nothing escapes this area */}
      <View style={[styles.gameScreen, { width: gameScreenWidth, height: gameScreenHeight }]}>
        <View style={styles.battleTop}>
          <View style={styles.battleBg} />
          <View style={styles.npcBox}>
            <Text style={styles.npcName}>{encounter.npcName}</Text>
            <Text style={styles.npcSub}>{encounter.title}</Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
        >
        <View style={styles.visualSection}>
          <VisualPropsView props={encounter.visualProps} />
        </View>

        {tutor && (
          <View style={styles.tutorCard}>
            <Text style={styles.tutorTitle}>AI Tutor</Text>
            <Text style={styles.tutorText}>{tutor.text}</Text>
          </View>
        )}

        {(localError || recorder.error) && (
          <View style={styles.errorSection}>
            <Text style={styles.errorText}>{combinedError}</Text>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Pressable
                style={styles.btn}
                onPress={() => {
                  recorder.resetError();
                  setLocalError(null);
                }}
              >
                <Text style={styles.btnText}>Try Again</Text>
              </Pressable>
              {isPermissionError && (
                <Pressable
                  style={styles.btnSecondary}
                  onPress={() => {
                    void Linking.openSettings();
                  }}
                >
                  <Text style={styles.btnText}>Open Settings</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        <View style={styles.turnSection}>
          {convo.turns.map((turn) => (
            <TurnCardView key={turn.turnId} turn={turn} />
          ))}
        </View>
      </ScrollView>
      </View>

      {/* Controls panel (like Pokemon buttons below screen) */}
      <SafeAreaView style={styles.controlsPanel} edges={['bottom']}>
        <View style={styles.buttonRow}>
          <Pressable
            style={[
              styles.micBtn,
              micDisabled && styles.btnDisabled,
              recorder.state === 'RECORDING' && styles.micBtnHot,
            ]}
            disabled={micDisabled}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
          >
            <Text style={styles.btnText}>
              {recorder.state === 'RECORDING' ? 'RECORDING…' : 'HOLD TO TALK'}
            </Text>
          </Pressable>

          <Pressable style={styles.btn} onPress={convo.reset}>
            <Text style={styles.btnText}>Reset</Text>
          </Pressable>

          <Pressable
            style={styles.btn}
            onPress={() => {
              void clearConversation(encounter.id);
              convo.reset();
            }}
          >
            <Text style={styles.btnText}>Clear</Text>
          </Pressable>

          <Pressable
            style={styles.btn}
            onPress={() => navigation.navigate('Conversations')}
          >
            <Text style={styles.btnText}>History</Text>
          </Pressable>

          <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
            <Text style={styles.btnText}>Back</Text>
          </Pressable>
        </View>
        <Text style={styles.hint}>규칙: NPC가 말하는 동안 다음 입력이 막힙니다.</Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  gameScreen: {
    backgroundColor: '#0B1020',
    overflow: 'hidden',
    borderBottomWidth: 3,
    borderBottomColor: '#1B2A55',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  title: { color: 'white', fontSize: 18, fontWeight: '800' },
  muted: { color: '#B7C0D8' },

  battleTop: { height: 140, position: 'relative' },
  battleBg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#1B2A55',
  },
  npcBox: {
    position: 'absolute',
    right: 16,
    bottom: 14,
    borderWidth: 2,
    borderColor: '#D6E2FF',
    backgroundColor: '#0E1630',
    borderRadius: 14,
    padding: 12,
    minWidth: 180,
  },
  npcName: { color: 'white', fontSize: 16, fontWeight: '900' },
  npcSub: { color: '#B7C0D8', marginTop: 4 },

  scrollArea: { flex: 1 },
  scrollContent: { padding: 14, gap: 12 },
  visualSection: {},
  turnSection: { gap: 10 },
  errorSection: { gap: 10 },

  tutorCard: {
    borderWidth: 1,
    borderColor: '#3A2A64',
    backgroundColor: '#1B1038',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  tutorTitle: { color: '#D6B4FF', fontWeight: '900' },
  tutorText: { color: 'white' },

  errorText: { color: '#FF6B6B', fontWeight: '700' },

  actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  controlsPanel: {
    flex: 1,
    backgroundColor: '#000000',
    paddingHorizontal: 14,
    paddingTop: 14,
    justifyContent: 'flex-start',
  },
  actionRowFixed: {
    backgroundColor: '#0B1020',
    paddingHorizontal: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#1B2A55',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  micBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: '#4C6FFF',
  },
  micBtnHot: { backgroundColor: '#FF3B30' },
  btnDisabled: { opacity: 0.45 },

  btn: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: '#13224A',
  },
  btnSecondary: {
    borderWidth: 1,
    borderColor: '#2A3C68',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: '#101A35',
  },
  btnText: { color: 'white', fontWeight: '900', fontSize: 13 },
  hint: {
    color: '#98A4C6',
    fontSize: 11,
    textAlign: 'center',
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
});
