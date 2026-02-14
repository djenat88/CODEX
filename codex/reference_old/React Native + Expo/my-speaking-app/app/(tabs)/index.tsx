import { Image } from 'expo-image';
import { Platform, StyleSheet, Button } from 'react-native';
import React, { useState } from 'react';
import { Audio } from 'expo-av';
import { OPENAI_API_KEY } from '@env';

import { HelloWave } from '@/components/hello-wave';
import ParallaxScrollView from '@/components/parallax-scroll-view';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Link } from 'expo-router';

// 디버그: API 키 로딩 상태 확인
console.log("API Key loaded:", OPENAI_API_KEY ? "✅ Found" : "❌ Not found");
console.log("API Key (first 10 chars):", OPENAI_API_KEY ? OPENAI_API_KEY.substring(0, 10) + "..." : "undefined");

export default function HomeScreen() {
  const [recording, setRecording] = useState<Audio.Recording | null>(null);

  // OpenAI 음성 인식 함수
  async function sendRecordingToOpenAI(uri: string | null) {
    if (!uri) {
      console.log("no recording uri");
      return;
    }

    if (!OPENAI_API_KEY) {
      console.log("OpenAI API key not found. Please check your .env file and app.json configuration.");
      return;
    }

    try {
      const formData = new FormData();
      formData.append("file", {
        // React Native용 파일 객체
        uri,
        name: "recording.m4a",
        type: "audio/m4a",
      } as any);

      formData.append("model", "whisper-1"); // OpenAI Whisper 모델
      formData.append("language", "ko"); // 한국어 설정

      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${OPENAI_API_KEY}`,
        },
        body: formData,
      });

      if (!res.ok) {
        console.log("OpenAI error:", await res.text());
        return;
      }

      const data = await res.json();
      console.log("OpenAI transcription response:", data);
      console.log("인식된 텍스트:", data.text);
    } catch (error) {
      console.log("OpenAI request failed:", error);
    }
  }

  return (
    <ParallaxScrollView
      headerBackgroundColor={{ light: '#A1CEDC', dark: '#1D3D47' }}
      headerImage={
        <Image
          source={require('@/assets/images/partial-react-logo.png')}
          style={styles.reactLogo}
        />
      }>
      <ThemedView style={styles.titleContainer}>
        <ThemedText type="title">내 첫 Expo 앱</ThemedText>
        <HelloWave />
      </ThemedView>
      <ThemedView style={styles.stepContainer}>
        <ThemedText type="subtitle">🎤 음성 녹음</ThemedText>
        <Button
          title={recording ? "녹음 종료" : "녹음 시작"}
          onPress={async () => {
            if (!recording) {
              const perm = await Audio.requestPermissionsAsync();
              if (perm.status !== 'granted') return;

              const rec = new Audio.Recording();
              await rec.prepareToRecordAsync(
                Audio.RecordingOptionsPresets.HIGH_QUALITY
              );
              await rec.startAsync();
              setRecording(rec);
            } else {
              await recording.stopAndUnloadAsync();
              const uri = recording.getURI();
              console.log("녹음 파일:", uri);
              setRecording(null);
              
              // OpenAI로 음성 인식 요청
              await sendRecordingToOpenAI(uri);
            }
          }}
        />
      </ThemedView>
      <ThemedView style={styles.stepContainer}>
        <ThemedText type="subtitle">Step 1: Try it</ThemedText>
        <ThemedText>
          Edit <ThemedText type="defaultSemiBold">app/(tabs)/index.tsx</ThemedText> to see changes.
          Press{' '}
          <ThemedText type="defaultSemiBold">
            {Platform.select({
              ios: 'cmd + d',
              android: 'cmd + m',
              web: 'F12',
            })}
          </ThemedText>{' '}
          to open developer tools.
        </ThemedText>
      </ThemedView>
      <ThemedView style={styles.stepContainer}>
        <Link href="/modal">
          <Link.Trigger>
            <ThemedText type="subtitle">Step 2: Explore</ThemedText>
          </Link.Trigger>
          <Link.Preview />
          <Link.Menu>
            <Link.MenuAction title="Action" icon="cube" onPress={() => alert('Action pressed')} />
            <Link.MenuAction
              title="Share"
              icon="square.and.arrow.up"
              onPress={() => alert('Share pressed')}
            />
            <Link.Menu title="More" icon="ellipsis">
              <Link.MenuAction
                title="Delete"
                icon="trash"
                destructive
                onPress={() => alert('Delete pressed')}
              />
            </Link.Menu>
          </Link.Menu>
        </Link>

        <ThemedText>
          {`Tap the Explore tab to learn more about what's included in this starter app.`}
        </ThemedText>
      </ThemedView>
      <ThemedView style={styles.stepContainer}>
        <ThemedText type="subtitle">Step 3: Get a fresh start</ThemedText>
        <ThemedText>
          {`When you're ready, run `}
          <ThemedText type="defaultSemiBold">npm run reset-project</ThemedText> to get a fresh{' '}
          <ThemedText type="defaultSemiBold">app</ThemedText> directory. This will move the current{' '}
          <ThemedText type="defaultSemiBold">app</ThemedText> to{' '}
          <ThemedText type="defaultSemiBold">app-example</ThemedText>.
        </ThemedText>
      </ThemedView>
    </ParallaxScrollView>
  );
}

const styles = StyleSheet.create({
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepContainer: {
    gap: 8,
    marginBottom: 8,
  },
  reactLogo: {
    height: 178,
    width: 290,
    bottom: 0,
    left: 0,
    position: 'absolute',
  },
});
