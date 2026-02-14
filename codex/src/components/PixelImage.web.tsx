import React, { memo } from 'react';
import { Image, ImageResizeMode, Platform, StyleProp, ImageStyle } from 'react-native';

export type PixelImageSource = number | { uri: string };

export type PixelImageProps = {
  source: PixelImageSource;
  width: number;
  height: number;
  resizeMode?: ImageResizeMode;
  style?: StyleProp<ImageStyle>;
};

export const PixelImage = memo(function PixelImage({ source, width, height, resizeMode = 'contain', style }: PixelImageProps) {
  return (
    <Image
      source={source}
      resizeMode={resizeMode}
      style={[
        { width, height },
        Platform.OS === 'web' ? ({ imageRendering: 'pixelated' } as any) : null,
        style,
      ]}
    />
  );
});
