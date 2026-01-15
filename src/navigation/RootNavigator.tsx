import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { enableScreens } from 'react-native-screens';

import type { RootStackParamList } from './types';
import { GameScreen } from '../screens/GameScreen';
import { EncounterScreen } from '../screens/EncounterScreen';
import { EditorScreen } from '../screens/EditorScreen';
import { MapEditorScreen } from '../screens/MapEditorScreen';
import { ConversationsScreen } from '../screens/ConversationsScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

enableScreens();

export function RootNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Game" component={GameScreen} options={{ title: 'CODEX' }} />
        <Stack.Screen
          name="Encounter"
          component={EncounterScreen}
          options={{ title: 'Encounter', presentation: 'card' }}
        />
        <Stack.Screen name="Editor" component={EditorScreen} options={{ title: 'Editor Mode' }} />
        <Stack.Screen name="MapEditor" component={MapEditorScreen} options={{ title: 'Map Editor' }} />
        <Stack.Screen name="Conversations" component={ConversationsScreen} options={{ title: 'History' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
