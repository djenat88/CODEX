import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TurnCard } from '../types/turn';
import { mockSpeak, stopSpeaking } from '../services/mock/mockTts';

export function TurnCardView({ turn }: { turn: TurnCard }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSpeakingNpc, setIsSpeakingNpc] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {
          // ignore
        }
        audioRef.current = null;
      }
    };
  }, []);

  const playMyAudio = useCallback(async () => {
    if (!turn.playerAudioUri) return;
    if (isPlaying) return;

    setIsPlaying(true);
    try {
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {
          // ignore
        }
        audioRef.current = null;
      }

      const audio = new globalThis.Audio(turn.playerAudioUri);
      audioRef.current = audio;

      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('Failed to play audio'));

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise.catch(reject);
        }
      });
    } finally {
      setIsPlaying(false);
    }
  }, [isPlaying, turn.playerAudioUri]);

  const replayNpc = useCallback(async () => {
    if (!turn.npcText) return;
    if (isSpeakingNpc) return;
    setIsSpeakingNpc(true);
    try {
      stopSpeaking();
      await mockSpeak(turn.npcText);
    } finally {
      setIsSpeakingNpc(false);
    }
  }, [isSpeakingNpc, turn.npcText]);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.badge}>Turn {turn.turnId}</Text>
        <Text style={styles.state}>{turn.state}</Text>
      </View>

      <Text style={styles.label}>You</Text>
      <Text style={styles.body}>{turn.playerTranscript ?? '...'}</Text>

      {!!turn.playerAudioUri && (
        <Pressable
          style={[styles.smallBtn, isPlaying && styles.smallBtnDisabled]}
          onPress={() => void playMyAudio()}
        >
          <Text style={styles.smallBtnText}>{isPlaying ? 'Playing…' : '▶ Play My Audio'}</Text>
        </Pressable>
      )}

      <Text style={[styles.label, { marginTop: 10 }]}>NPC</Text>
      <Text style={styles.body}>{turn.npcText ?? '...'}</Text>

      {!!turn.npcText && (
        <Pressable
          style={[styles.smallBtn, isSpeakingNpc && styles.smallBtnDisabled]}
          onPress={() => void replayNpc()}
        >
          <Text style={styles.smallBtnText}>{isSpeakingNpc ? 'Speaking…' : 'Replay NPC'}</Text>
        </Pressable>
      )}

      {turn.state === 'ERROR' && !!turn.errorMessage && (
        <Text style={styles.error}>{turn.errorMessage}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#263660',
    backgroundColor: '#0F1A37',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  badge: { color: 'white', fontWeight: '800' },
  state: { color: '#A9B6DB', fontWeight: '700' },
  label: { color: '#7FA0FF', fontWeight: '800', fontSize: 12 },
  error: { color: '#FF6B6B', marginTop: 8 },

  smallBtn: {
    alignSelf: 'flex-start',
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#2A3C68',
    backgroundColor: '#101A35',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    maxWidth: 220,
  },
  smallBtnDisabled: { opacity: 0.55 },
  smallBtnText: { color: 'white', fontWeight: '800', fontSize: 12, flexShrink: 1, flexWrap: 'wrap' },
  body: { color: 'white', flexShrink: 1 },
});
