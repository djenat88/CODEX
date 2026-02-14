import React, { memo, useMemo } from 'react';
import { View } from 'react-native';
import { RAINBOW_7 } from '../storage/portraitPalette';

type Props = {
  pixels: string; // length = size*size, '0'..'7'
  size: number;
  pixelSize: number;
  colors?: readonly string[]; // length = 7
  backgroundColor?: string;
};

export const DotArtView = memo(function DotArtView({
  pixels,
  size,
  pixelSize,
  colors = RAINBOW_7,
  backgroundColor = 'transparent',
}: Props) {
  const rows = useMemo(() => {
    const out: string[] = [];
    for (let y = 0; y < size; y++) {
      out.push(pixels.slice(y * size, (y + 1) * size));
    }
    return out;
  }, [pixels, size]);

  return (
    <View style={{ backgroundColor, padding: 2 }}>
      {rows.map((row, y) => (
        <View key={y} style={{ flexDirection: 'row', marginVertical: 0 }}>
          {Array.from(row).map((ch, x) => {
            const idx = ch.charCodeAt(0) - 48; // '0'
            const color = idx <= 0 ? 'transparent' : colors[idx - 1] ?? 'transparent';
            return (
              <View
                key={x}
                style={{
                  width: pixelSize,
                  height: pixelSize,
                  backgroundColor: color,
                  margin: 0,
                  padding: 0,
                }}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
});
