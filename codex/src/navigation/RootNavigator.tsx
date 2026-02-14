import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { enableScreens } from 'react-native-screens';
import { Platform } from 'react-native';

import type { RootStackParamList } from './types';
import { GameScreen } from '../screens/GameScreen';
import { EncounterScreen } from '../screens/EncounterScreen';
import { EditorScreen } from '../screens/EditorScreen';
import { MapEditorScreen } from '../screens/MapEditorScreen_new';
import { DimensionScreen } from '../screens/DimensionScreen';
import { ConversationsScreen } from '../screens/ConversationsScreen';
import { ArtScreen } from '../screens/ArtScreen';
import { StudyScreen } from '../screens/StudyScreen';
import { AiBuilderScreen } from '../screens/AiBuilderScreen';
import { GameHistoryScreen } from '../screens/GameHistoryScreen';
import { LobbyScreen } from '../screens/LobbyScreen';
import { CharacterCreatorScreen } from '../screens/CharacterCreatorScreen';
import { Pressable, Text } from 'react-native';

const Stack = createNativeStackNavigator<RootStackParamList>();

enableScreens();

export function RootNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Lobby">
        <Stack.Screen name="Lobby" component={LobbyScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Game" component={GameScreen} options={{ title: 'CODEX' }} />
        <Stack.Screen
          name="Encounter"
          component={EncounterScreen}
          options={{
            presentation: 'card',
            animation: 'none',
            headerShown: false,
          }}
        />
        <Stack.Screen name="Editor" component={EditorScreen} options={{ title: '편집 모드' }} />
        <Stack.Screen name="AiBuilder" component={AiBuilderScreen} options={{ title: 'AI 생성' }} />
        <Stack.Screen name="GameHistory" component={GameHistoryScreen} options={{ title: '게임 기록' }} />
        <Stack.Screen
          name="MapEditor"
          component={MapEditorScreen}
          options={{
            title: '맵 에디터',
            presentation: 'modal',
            animation: 'slide_from_bottom',
            ...(Platform.OS === 'web' ? {
              animationTypeForReplace: 'push',
              // @ts-ignore - Web-only style override
              cardStyle: {
                transform: [{ perspective: 1000 }],
              },
            } : {}),
          }}
        />
        <Stack.Screen
          name="Dimension"
          component={DimensionScreen}
          options={{
            title: '차원 관리',
            presentation: 'card',
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen name="Conversations" component={ConversationsScreen} options={{ title: '대화 기록' }} />
        <Stack.Screen name="Art" component={ArtScreen} options={{ title: '아트' }} />
        <Stack.Screen name="CharacterCreator" component={CharacterCreatorScreen} options={{ title: '캐릭터 생성' }} />
        <Stack.Screen name="Study" component={StudyScreen} options={{ headerShown: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
