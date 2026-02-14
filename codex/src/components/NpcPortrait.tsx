import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

type Palette = Record<string, string>;

function PixelArt({ pixels, palette, pixelSize }: { pixels: string[]; palette: Palette; pixelSize: number }) {
  const rows = useMemo(() => pixels.map((row) => row.split('')), [pixels]);
  return (
    <View style={{ flexDirection: 'column' }}>
      {rows.map((row, y) => (
        <View key={y} style={{ flexDirection: 'row' }}>
          {row.map((ch, x) => {
            const color = palette[ch] ?? 'transparent';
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
}

export const ClerkPortrait = memo(function ClerkPortrait({ pixelSize = 4 }: { pixelSize?: number }) {
  // 20x20 pixel portrait (dot style): fast-food burger clerk (cap + headset + burger tray)
  const pixels = [
    '....................',
    '......RRRRRRRR......',
    '....RRRRRRRRRRRR....',
    '...RRRRRWWWWRRRRR...',
    '..RRRRWWYYWWRRRRRR..',
    '..RRRRRWWWWRRRRRR...',
    '....WWWWWWWWWW......',
    '...HHHHHHHHHHH......',
    '..HHSSSSSSSSSSHH....',
    '..HSSSSSSSSSSSSHK...',
    '..HSSFEE....EEFSHK..',
    '..HSSFP...MMPSSHK...',
    '..HSSSFFFFFSSSSHK...',
    '..UUUUUUUUUUUUUKK...',
    '..UUUUUWWUUUUUUUKK..',
    '..UUUUUUSSQQQQQQQ...',
    '..UUUUUUSQQQYYYQQ...',
    '..UUUUUUSQQQLTLQQ...',
    '..UUUUUUSQQQYYYQQ...',
    '.....OOOOOOOOOO.....',
  ];

  const palette: Palette = {
    '.': 'transparent',
    // Cap / logo
    R: '#FF4D4D',
    W: '#F2F6FF',
    Y: '#FFD34A',
    // Hair / headset
    H: '#1A2238',
    K: '#0B1020',
    // Face
    S: '#F2C6A0',
    F: '#E9B98A',
    E: '#0B1020',
    P: '#FF7A8A',
    M: '#D83A3A',
    // Uniform / pants
    U: '#E43B2C',
    O: '#101A35',
    // Tray + burger
    Q: '#C8D0E8',
    T: '#7A3E22',
    L: '#44D07B',
  };

  return (
    <View style={styles.root} pointerEvents="none">
      <PixelArt pixels={pixels} palette={palette} pixelSize={pixelSize} />
    </View>
  );
});

export const GenericPortrait = memo(function GenericPortrait({ pixelSize = 4 }: { pixelSize?: number }) {
  const pixels = [
    '................',
    '.....GGGGGG.....',
    '....GGGGGGGG....',
    '...GGGGGGGGGG...',
    '..GGGSSSSSSGGG..',
    '..GGSSSSSSSSGG..',
    '..GGSSSFFSSSGG..',
    '..GGSSFIIFFSGG..',
    '..GGSSFIIFFSGG..',
    '..GGSSSFFSSSGG..',
    '..GGSSSSSSSSGG..',
    '..GGGSSSSSSGGG..',
    '...GGGGGGGGGG...',
    '....GGGGGGGG....',
    '.....GGGGGG.....',
    '................',
  ];
  const palette: Palette = {
    '.': 'transparent',
    G: '#223055',
    S: '#B7C0D8',
    F: '#95A2C9',
    I: '#0B1020',
  };

  return (
    <View style={styles.root} pointerEvents="none">
      <PixelArt pixels={pixels} palette={palette} pixelSize={pixelSize} />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
