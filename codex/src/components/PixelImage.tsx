import React, { memo } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import {
  Canvas,
  FilterMode,
  Image as SkImage,
  MipmapMode,
  useImage,
} from '@shopify/react-native-skia';

export type PixelImageSource = number | { uri: string };

export type PixelImageProps = {
  source: PixelImageSource;
  width: number;
  height: number;
  style?: StyleProp<ViewStyle>;
};

export const PixelImage = memo(function PixelImage({ source, width, height, style }: PixelImageProps) {
  const skSource = typeof source === 'number' ? source : source.uri;
  const img = useImage(skSource);

  return (
    <View style={[{ width, height }, style]} pointerEvents="none">
      <Canvas style={{ width, height }}>
        {img && (
          <SkImage
            image={img}
            x={0}
            y={0}
            width={width}
            height={height}
            sampling={{ filter: FilterMode.Nearest, mipmap: MipmapMode.None }}
          />
        )}
      </Canvas>
    </View>
  );
});
