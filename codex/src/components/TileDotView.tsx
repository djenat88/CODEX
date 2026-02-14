import React, { memo } from 'react';
import { View } from 'react-native';

type Props = {
  pixels: string; // 256 chars for 16x16
  palette: string[];
  pixelSize?: number;
};

export const TileDotView = memo(function TileDotView({
  pixels,
  palette,
  pixelSize = 2,
}: Props) {
  const size = 16; // 16x16 타일
  const rows: string[] = [];
  
  for (let y = 0; y < size; y++) {
    rows.push(pixels.slice(y * size, (y + 1) * size));
  }

  return (
    <View>
      {rows.map((row, y) => (
        <View key={y} style={{ flexDirection: 'row' }}>
          {Array.from(row).map((ch, x) => {
            const idx = ch.charCodeAt(0) - 48; // '0' -> 0, '1' -> 1, etc.
            const color = idx <= 0 ? 'transparent' : palette[idx - 1] ?? 'transparent';
            return (
              <View
                key={x}
                style={{
                  width: pixelSize,
                  height: pixelSize,
                  backgroundColor: color,
                }}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
});
