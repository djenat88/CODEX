import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { PixelText } from '../components/PixelText';

type Props = NativeStackScreenProps<RootStackParamList, 'Lobby'>;

export function LobbyScreen({ navigation }: Props) {
  const blink = useRef(new Animated.Value(1)).current;

  const startGame = useCallback(() => {
    navigation.replace('Game');
  }, [navigation]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.2, duration: 480, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 480, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);

  // 웹: 아무 키 → 시작
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = () => startGame();
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [startGame]);

  // PixelText는 "타일 기준"으로 크기 결정
  const titleSize = useMemo(() => 10, []);
  const pressSize = useMemo(() => 4, []);

  return (
    <SafeAreaView style={styles.root}>
      <Pressable style={styles.pressable} onPress={startGame}>
        <View style={styles.layout}>
          <View style={styles.titleBlock}>
            <PixelText text="CODEX" pixelSize={titleSize} color="#F7F9FF" letterSpacing={3} />
            <View style={styles.underline} />
          </View>

          <Animated.View style={[styles.bottomBlock, { opacity: blink }]}>
            <PixelText text="PRESS ANY BUTTON" pixelSize={pressSize} color="#E6ECFF" letterSpacing={2} />
          </Animated.View>
        </View>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#070b16',
  },

  pressable: {
    flex: 1,
    paddingHorizontal: 24,
    paddingVertical: 24,
  },

  layout: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  titleBlock: {
    width: '100%',
    alignItems: 'center',
    paddingTop: 36,
    gap: 16,
  },

  // 둥근 바 제거 → 픽셀 바
  underline: {
    width: '80%',
    height: 16,
    borderRadius: 0,
    backgroundColor: '#E6ECFF',
    alignSelf: 'center',
  },

  bottomBlock: {
    width: '100%',
    alignItems: 'center',
  },
});
