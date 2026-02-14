import React, { memo } from 'react';
import { View } from 'react-native';

import type { TileCanvasLayerProps } from './TileCanvasLayer.web';

// Native: we already have SkiaTileMapView for fast rendering.
// Provide a safe no-op component for parity.
export const TileCanvasLayer = memo(function TileCanvasLayer(_props: TileCanvasLayerProps) {
  return <View pointerEvents="none" />;
});
