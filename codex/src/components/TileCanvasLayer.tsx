import React from 'react';
import { Platform } from 'react-native';

import type { TileCanvasLayerProps } from './TileCanvasLayer.web';

type ImplType = React.ComponentType<TileCanvasLayerProps>;

const Impl: ImplType =
  Platform.OS === 'web'
    ? (require('./TileCanvasLayer.web') as any).TileCanvasLayer
    : (require('./TileCanvasLayer.native') as any).TileCanvasLayer;

export function TileCanvasLayer(props: TileCanvasLayerProps) {
  return <Impl {...props} />;
}

export type { TileCanvasLayerProps };
