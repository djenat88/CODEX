import React, { memo } from 'react';
import { View } from 'react-native';

type PixelTextProps = {
  text: string;
  color?: string;
  pixelSize?: number;
  letterSpacing?: number;
  lineSpacing?: number;
};

const FONT: Record<string, string[]> = {
  A: [
    '01110',
    '10001',
    '10001',
    '11111',
    '10001',
    '10001',
    '10001',
  ],
  B: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10001',
    '10001',
    '11110',
  ],
  C: [
    '01111',
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '01111',
  ],
  D: [
    '11110',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '11110',
  ],
  E: [
    '11111',
    '10000',
    '10000',
    '11110',
    '10000',
    '10000',
    '11111',
  ],
  N: [
    '10001',
    '11001',
    '10101',
    '10011',
    '10001',
    '10001',
    '10001',
  ],
  O: [
    '01110',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '01110',
  ],
  P: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10000',
    '10000',
    '10000',
  ],
  R: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10100',
    '10010',
    '10001',
  ],
  S: [
    '01111',
    '10000',
    '10000',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  T: [
    '11111',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
  ],
  U: [
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '01110',
  ],
  X: [
    '10001',
    '01010',
    '00100',
    '00100',
    '00100',
    '01010',
    '10001',
  ],
  Y: [
    '10001',
    '01010',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
  ],
  ' ': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
  ],
};

export const PixelText = memo(function PixelText({
  text,
  color = '#F7F9FF',
  pixelSize = 6,
  letterSpacing = 2,
  lineSpacing = 6,
}: PixelTextProps) {
  const lines = text.toUpperCase().split('\n');

  return (
    <View style={{ gap: lineSpacing }}>
      {lines.map((line, lineIdx) => (
        <View key={`${lineIdx}-${line}`} style={{ flexDirection: 'row' }}>
          {Array.from(line).map((ch, idx) => {
            const glyph = FONT[ch] ?? FONT[' '];
            return (
              <View
                key={`${lineIdx}-${idx}-${ch}`}
                style={{
                  width: pixelSize * 5,
                  height: pixelSize * 7,
                  marginRight: idx === line.length - 1 ? 0 : letterSpacing,
                }}
              >
                {glyph.map((row, y) => (
                  <View key={`${lineIdx}-${idx}-row-${y}`} style={{ flexDirection: 'row' }}>
                    {Array.from(row).map((bit, x) => (
                      <View
                        key={`${lineIdx}-${idx}-${x}-${y}`}
                        style={{
                          width: pixelSize,
                          height: pixelSize,
                          backgroundColor: bit === '1' ? color : 'transparent',
                        }}
                      />
                    ))}
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});
