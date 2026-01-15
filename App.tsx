import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { LogBox, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { RootNavigator } from './src/navigation/RootNavigator';

if (__DEV__) {
  // Native (and sometimes web) warnings routed through RN.
  LogBox.ignoreLogs([
    '[expo-av]: Expo AV has been deprecated',
    'props.pointerEvents is deprecated',
  ]);

  // Web console warnings (Expo web + React Native Web) often bypass LogBox.
  if (Platform.OS === 'web') {
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      const first = args[0];
      const msg = typeof first === 'string' ? first : '';

      if (msg.includes('[expo-av]: Expo AV has been deprecated')) return;
      if (msg.includes('props.pointerEvents is deprecated')) return;

      originalWarn(...args);
    };
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <RootNavigator />
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}
