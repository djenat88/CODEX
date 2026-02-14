import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { LogBox, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { RootNavigator } from './src/navigation/RootNavigator';

if (__DEV__) {
  // Native (and sometimes web) warnings routed through RN.
  LogBox.ignoreLogs([
    '[expo-av]: Expo AV has been deprecated',
    'props.pointerEvents is deprecated',
  ]);

  // Web console warnings (Expo web + React Native Web) often bypass LogBox.
  if (Platform.OS === 'web') {
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      const first = args[0];
      const msg = typeof first === 'string' ? first : '';

      if (msg.includes('[expo-av]: Expo AV has been deprecated')) return;
      if (msg.includes('props.pointerEvents is deprecated')) return;

      originalWarn(...args);
    };
  }
}

export default function App() {
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof document === 'undefined') return;

    // Prevent double-tap/pinch zoom and page panning on web.
    const viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) {
      viewport.setAttribute(
        'content',
        'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover',
      );
    }
    const lockStyle = document.createElement('style');
    lockStyle.setAttribute('data-codex', 'no-zoom-pan');
    lockStyle.textContent = `
      html, body { overscroll-behavior: none; touch-action: manipulation; }
      body { overflow: hidden; }
    `;
    document.head.appendChild(lockStyle);

    // Fix viewport to Galaxy S20 Ultra dimensions (web preview) and center it.
    const viewportSizeStyle = document.createElement('style');
    viewportSizeStyle.setAttribute('data-codex', 'fixed-viewport');
    viewportSizeStyle.textContent = `
      html, body { width: 100%; height: 100%; margin: 0; padding: 0; display: flex; justify-content: center; align-items: center; }
      #root { width: 412px; height: 915px; overflow: hidden; position: relative; }
    `;
    document.head.appendChild(viewportSizeStyle);

    // Fit the fixed viewport into the available window even when the browser zoom is different.
    // (We disable page scroll above, so without this, users with high zoom may not see the full UI.)
    const ROOT_W = 412;
    const ROOT_H = 915;
    const applyRootScale = () => {
      const root = document.getElementById('root');
      if (!root) return;

      // Prefer visualViewport which reflects browser zoom on many browsers.
      const vv = window.visualViewport;
      const w = Math.max(1, vv?.width ?? window.innerWidth);
      const h = Math.max(1, vv?.height ?? window.innerHeight);
      const pageZoom = Math.max(1e-3, vv?.scale ?? 1);

      // Fit to available space, then counteract page zoom so different users see the same effective size.
      const fitScale = Math.min(w / ROOT_W, h / ROOT_H, 1);
      const scale = Math.min(1, fitScale / pageZoom);

      // Keep centered: flex centers the layout box; scaling from the center preserves that.
      (root.style as any).transformOrigin = 'center center';
      (root.style as any).transform = `scale(${scale})`;
    };

    applyRootScale();
    window.addEventListener('resize', applyRootScale);
    window.visualViewport?.addEventListener('resize', applyRootScale);
    window.visualViewport?.addEventListener('scroll', applyRootScale);

    // Cursor (web-only)
    // - If EXPO_PUBLIC_WEB_CURSOR_URL is set, use that image as cursor.
    // - Otherwise fall back to the built-in pixel cursor (16x16) for a crisp retro feel.

    const parseHotspot = (raw: string | undefined): { x: number; y: number } => {
      const v = (raw ?? '').trim();
      if (!v) return { x: 0, y: 0 };
      const parts = v.includes(',') ? v.split(',') : v.split(/\s+/);
      const x = Number.parseInt((parts[0] ?? '0').trim(), 10);
      const y = Number.parseInt((parts[1] ?? '0').trim(), 10);
      return {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
      };
    };

    const customCursorUrlRaw = (process.env.EXPO_PUBLIC_WEB_CURSOR_URL ?? '').trim();
    const hotspot = parseHotspot(process.env.EXPO_PUBLIC_WEB_CURSOR_HOTSPOT);

    const applyCursor = (cursorCss: string) => {
      const styleEl = document.createElement('style');
      styleEl.setAttribute('data-codex', 'pixel-cursor');
      styleEl.textContent = `
        html, body, #root { cursor: ${cursorCss}, auto !important; }
        * { cursor: ${cursorCss}, auto !important; }
        button, a, input, textarea, select, [role='button'] { cursor: ${cursorCss}, auto !important; }
      `;
      document.head.appendChild(styleEl);

      // Also set inline cursor with !important to cover elements/styles that don't inherit.
      document.documentElement.style.setProperty('cursor', `${cursorCss}, auto`, 'important');
      document.body.style.setProperty('cursor', `${cursorCss}, auto`, 'important');
      const rootEl = document.getElementById('root');
      if (rootEl) rootEl.style.setProperty('cursor', `${cursorCss}, auto`, 'important');

      return styleEl;
    };

    // Custom cursor via env var (URL or data:image/png;base64,...) 
    if (customCursorUrlRaw) {
      const cursorCss = `url("${customCursorUrlRaw}") ${hotspot.x} ${hotspot.y}`;
      const styleEl = applyCursor(cursorCss);

      return () => {
        document.documentElement.style.removeProperty('cursor');
        document.body.style.removeProperty('cursor');
        const root = document.getElementById('root');
        if (root) {
          root.style.removeProperty('cursor');
          (root.style as any).transform = '';
          (root.style as any).transformOrigin = '';
        }
        styleEl.remove();
        lockStyle.remove();
        viewportSizeStyle.remove();
        window.removeEventListener('resize', applyRootScale);
        window.visualViewport?.removeEventListener('resize', applyRootScale);
        window.visualViewport?.removeEventListener('scroll', applyRootScale);
      };
    }

    // Pixel cursor (16x16) – keeps a crisp, retro feel.
    const rows = [
      '#...............',
      '##..............',
      '#w#.............',
      '#ww#............',
      '#www#...........',
      '#wwww#..........',
      '#wwwww#.........',
      '#wwwwww#........',
      '#wwwwwww#.......',
      '#wwww####.......',
      '#www#...........',
      '#ww#............',
      '#w#.............',
      '##..............',
      '#...............',
      '................',
    ];

    // Some browsers ignore SVG cursors; generate a PNG cursor via canvas instead.
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');

    // If canvas isn't available for some reason, bail without changing cursor.
    if (!ctx) return;

    const hexToRgba = (hex: string): [number, number, number, number] => {
      const h = hex.replace('#', '');
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      return [r, g, b, 255];
    };

    const OUTLINE = hexToRgba('#101A35');
    const WHITE = hexToRgba('#FFFFFF');
    const TRANSPARENT: [number, number, number, number] = [0, 0, 0, 0];

    const img = ctx.createImageData(16, 16);
    for (let y = 0; y < 16; y++) {
      const row = rows[y] ?? '................';
      for (let x = 0; x < 16; x++) {
        const c = row[x] ?? '.';
        const rgba = c === '#' ? OUTLINE : c === 'w' ? WHITE : TRANSPARENT;
        const idx = (y * 16 + x) * 4;
        img.data[idx + 0] = rgba[0];
        img.data[idx + 1] = rgba[1];
        img.data[idx + 2] = rgba[2];
        img.data[idx + 3] = rgba[3];
      }
    }
    ctx.putImageData(img, 0, 0);

    const pngDataUrl = canvas.toDataURL('image/png');
    const cursorCss = `url("${pngDataUrl}") 0 0`;
    const styleEl = applyCursor(cursorCss);

    return () => {
      document.documentElement.style.removeProperty('cursor');
      document.body.style.removeProperty('cursor');
      const root = document.getElementById('root');
      if (root) {
        root.style.removeProperty('cursor');
        (root.style as any).transform = '';
        (root.style as any).transformOrigin = '';
      }
      styleEl.remove();
      lockStyle.remove();
      viewportSizeStyle.remove();
      window.removeEventListener('resize', applyRootScale);
      window.visualViewport?.removeEventListener('resize', applyRootScale);
      window.visualViewport?.removeEventListener('scroll', applyRootScale);
    };
  }, []);

  return (
    <SafeAreaProvider>
      <RootNavigator />
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}
