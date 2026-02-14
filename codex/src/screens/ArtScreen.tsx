import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import type { RootStackParamList } from '../navigation/types';
import { DotArtView } from '../components/DotArtView';
import { CLERK_7 } from '../storage/portraitPalette';
import {
  PORTRAIT_SIZE,
  clearPortrait,
  createBlankPortrait,
  loadPortrait,
  savePortrait,
  type PortraitData,
} from '../storage/portraitStorage';
import { ScreenTransition } from '../navigation/ScreenTransition';

type Props = NativeStackScreenProps<RootStackParamList, 'Art'>;

const TARGET_ID = 'BURGER_CLERK' as const;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function setPixel(pixels: string, idx: number, ch: string): string {
  if (pixels[idx] === ch) return pixels;
  return pixels.slice(0, idx) + ch + pixels.slice(idx + 1);
}

export function ArtScreen({ navigation }: Props) {
  const dims = useWindowDimensions();
  const [portrait, setPortrait] = useState<PortraitData>(() => createBlankPortrait(PORTRAIT_SIZE));
  const [selected, setSelected] = useState<number>(1); // 0=eraser, 1..7 rainbow
  const [isDirty, setIsDirty] = useState(false);
  const [isTransitionVisible, setIsTransitionVisible] = useState(false);

  useEffect(() => {
    setIsTransitionVisible(true);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const saved = await loadPortrait(TARGET_ID);
      if (!mounted) return;
      if (saved) setPortrait(saved);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const onPressCell = useCallback(
    (x: number, y: number) => {
      const idx = y * PORTRAIT_SIZE + x;
      const ch = String(selected);
      setPortrait((p) => ({ ...p, pixels: setPixel(p.pixels, idx, ch) }));
      setIsDirty(true);
    },
    [selected]
  );

  const pixelSize = useMemo(() => {
    // Fit entire board on screen without scrolling.
    // Leave room for header + toolbars + palette.
    const horizontalPadding = 14 * 2 + 10 * 2; // outer padding + board inner padding
    const approxToolbarHeight = 220; // safe-ish estimate across platforms
    const availW = Math.max(160, dims.width - horizontalPadding);
    const availH = Math.max(160, dims.height - approxToolbarHeight);
    const fit = Math.floor(Math.min(availW / PORTRAIT_SIZE, availH / PORTRAIT_SIZE));
    // Allow larger pixels on big screens for readability.
    return clamp(fit, 6, 28);
  }, [dims.height, dims.width]);

  const grid = useMemo(() => {
    // Render 64 rows; each cell is a Pressable overlay so we can keep the visual layer simple.
    const rows = Array.from({ length: PORTRAIT_SIZE }, (_, y) => y);
    const cols = Array.from({ length: PORTRAIT_SIZE }, (_, x) => x);

    const boardPx = PORTRAIT_SIZE * pixelSize;

    return (
      <View style={{ position: 'relative' }}>
        <DotArtView
          pixels={portrait.pixels}
          size={PORTRAIT_SIZE}
          pixelSize={pixelSize}
          colors={CLERK_7}
          backgroundColor="#0E1630"
        />

        {/* Grid overlay */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { width: boardPx, height: boardPx }]}>
          {Array.from({ length: PORTRAIT_SIZE + 1 }, (_, i) => i).map((i) => {
            const major = i % 8 === 0;
            const w = major ? 2 : 1;
            const c = major ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.10)';
            const pos = i * pixelSize;
            return (
              <React.Fragment key={i}>
                <View style={{ position: 'absolute', left: pos, top: 0, bottom: 0, width: w, backgroundColor: c }} />
                <View style={{ position: 'absolute', top: pos, left: 0, right: 0, height: w, backgroundColor: c }} />
              </React.Fragment>
            );
          })}
        </View>

        {/* Interaction layer */}
        <View style={[StyleSheet.absoluteFill, { opacity: 0.01 }]} pointerEvents="box-none">
          {rows.map((y) => (
            <View key={y} style={{ flexDirection: 'row' }}>
              {cols.map((x) => (
                <Pressable
                  key={x}
                  onPress={() => onPressCell(x, y)}
                  style={{ width: pixelSize, height: pixelSize }}
                />
              ))}
            </View>
          ))}
        </View>
      </View>
    );
  }, [onPressCell, pixelSize, portrait.pixels]);

  const save = useCallback(async () => {
    await savePortrait(TARGET_ID, portrait);
    setIsDirty(false);
  }, [portrait]);

  const reset = useCallback(async () => {
    const blank = createBlankPortrait(PORTRAIT_SIZE);
    setPortrait(blank);
    setIsDirty(true);
  }, []);

  const clearSaved = useCallback(async () => {
    await clearPortrait(TARGET_ID);
    const blank = createBlankPortrait(PORTRAIT_SIZE);
    setPortrait(blank);
    setIsDirty(false);
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Art (32×32)</Text>
        <Text style={styles.muted}>Burger Clerk portrait</Text>
      </View>

      <View style={styles.toolbar}>
        <Pressable style={[styles.btn, isDirty && styles.btnHot]} onPress={() => void save()}>
          <Text style={styles.btnText}>Save</Text>
        </Pressable>

        <Pressable style={styles.btnSecondary} onPress={reset}>
          <Text style={styles.btnText}>Clear</Text>
        </Pressable>

        <Pressable style={styles.btnSecondary} onPress={() => void clearSaved()}>
          <Text style={styles.btnText}>Reset Saved</Text>
        </Pressable>

        <Pressable style={styles.btnSecondary} onPress={() => navigation.goBack()}>
          <Text style={styles.btnText}>Back</Text>
        </Pressable>
      </View>

      <View style={styles.toolbar}>
        <Text style={styles.muted}>{Platform.OS === 'web' ? 'Click to paint' : 'Tap to paint'}</Text>
        <Text style={styles.muted}>Pixel size: {pixelSize}</Text>
      </View>

      <View style={styles.paletteRow}>
        <Pressable
          style={[styles.swatch, selected === 0 && styles.swatchSelected, { backgroundColor: '#0B1020' }]}
          onPress={() => setSelected(0)}
        >
          <Text style={styles.swatchLabel}>E</Text>
        </Pressable>
        {CLERK_7.map((c, i) => {
          const idx = i + 1;
          return (
            <Pressable
              key={c}
              style={[styles.swatch, selected === idx && styles.swatchSelected, { backgroundColor: c }]}
              onPress={() => setSelected(idx)}
            />
          );
        })}
      </View>

      <View style={styles.boardOuter}>
        <View style={styles.boardInner}>{grid}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  header: { padding: 14, gap: 4 },
  title: { color: 'white', fontSize: 18, fontWeight: '900' },
  muted: { color: '#B7C0D8' },

  toolbar: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'center',
  },

  btn: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#4C6FFF',
  },
  btnHot: { backgroundColor: '#FF5A5A' },
  btnSecondary: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#1B2A55',
  },
  btnText: { color: 'white', fontWeight: '800' },

  paletteRow: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#0E1630',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: { borderColor: '#D6E2FF' },
  swatchLabel: { color: 'white', fontWeight: '900' },

  scrollOuter: { padding: 14 },
  scrollInner: {
    backgroundColor: '#0E1630',
    borderRadius: 16,
    padding: 10,
    borderWidth: 2,
    borderColor: '#1B2A55',
  },
  boardOuter: { padding: 14, alignItems: 'center', justifyContent: 'center' },
  boardInner: {
    backgroundColor: '#0E1630',
    borderRadius: 16,
    padding: 10,
    borderWidth: 2,
    borderColor: '#1B2A55',
  },
});
