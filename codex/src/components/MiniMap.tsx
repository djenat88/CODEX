import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

// ── 타일 → RGB 색상 매핑 ──
function miniRGB(tileId: number): [number, number, number] {
  if (tileId < 0) return [11, 16, 32];
  if (tileId === 0) return [168, 216, 160]; // floor
  if (tileId === 3) return [120, 200, 96]; // grass
  if (tileId === 90 || tileId === 93) return [216, 200, 120]; // dirt
  if (tileId === 91) return [160, 160, 168]; // stone
  if (tileId === 2) return [80, 144, 224]; // water
  if (tileId === 7) return [48, 104, 48]; // tree
  if (tileId === 5) return [64, 128, 64]; // bush
  if (tileId >= 100 && tileId <= 103) return [40, 88, 40]; // 큰나무
  if (tileId === 6) return [128, 136, 136]; // rock
  if (tileId >= 110 && tileId <= 113) return [112, 120, 120]; // 큰바위
  if (tileId === 10) return [192, 64, 64]; // roof
  if (tileId === 12) return [176, 112, 80]; // house
  if (tileId === 13) return [80, 112, 192]; // shop
  if (tileId === 14) return [192, 160, 80]; // school
  if (tileId === 15) return [80, 176, 80]; // park
  if (tileId === 1) return [80, 80, 104]; // wall
  if (tileId === 11) return [144, 112, 80]; // fence
  if (tileId === 8) return [192, 144, 80]; // door
  if (tileId === 9) return [128, 192, 224]; // window
  if (tileId === 4) return [224, 160, 192]; // flower
  return [168, 216, 160]; // default grass
}

type MiniMapProps = {
  tiles: number[];
  mapWidth: number;
  mapHeight: number;
  playerX: number;
  playerY: number;
  npcs?: Array<{ x: number; y: number; name?: string }>;
  portals?: Array<{ fromX: number; fromY: number; label?: string }>;
};

// ── 타일 데이터 → base64 PNG 생성 (네이티브용) ──
// 간단한 BMP-like 접근: 실제로는 웹에서만 canvas 사용

// ══════════════════════════════════════════════════
// ── 웹 전용: Canvas 기반 미니맵 ──
// ══════════════════════════════════════════════════

function MiniMapCanvasCorner({
  tiles, mapWidth, mapHeight, playerX, playerY, npcs, portals, onPress,
}: MiniMapProps & { onPress: () => void }) {
  const MINI_SIZE = 90;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // 타일 이미지 데이터를 한 번만 계산
  const tileImageData = useMemo(() => {
    const data = new Uint8ClampedArray(MINI_SIZE * MINI_SIZE * 4);
    for (let py = 0; py < MINI_SIZE; py++) {
      for (let px = 0; px < MINI_SIZE; px++) {
        const tx = Math.floor((px / MINI_SIZE) * mapWidth);
        const ty = Math.floor((py / MINI_SIZE) * mapHeight);
        const idx = ty * mapWidth + tx;
        const tileId = tiles[idx] ?? 0;
        const [r, g, b] = miniRGB(tileId);
        const off = (py * MINI_SIZE + px) * 4;
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }
    return data;
  }, [tiles, mapWidth, mapHeight]);

  // canvas에 그리기
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 타일 배경
    const imgData = new ImageData(tileImageData, MINI_SIZE, MINI_SIZE);
    ctx.putImageData(imgData, 0, 0);

    // 포탈 점
    (portals ?? []).forEach((p) => {
      const px = (p.fromX / mapWidth) * MINI_SIZE;
      const py = (p.fromY / mapHeight) * MINI_SIZE;
      ctx.fillStyle = '#A070FF';
      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fill();
    });

    // NPC 점
    (npcs ?? []).forEach((n) => {
      const nx = (n.x / mapWidth) * MINI_SIZE;
      const ny = (n.y / mapHeight) * MINI_SIZE;
      ctx.fillStyle = '#FFD700';
      ctx.beginPath();
      ctx.arc(nx, ny, 2, 0, Math.PI * 2);
      ctx.fill();
    });

    // 플레이어 점
    const ppx = (playerX / mapWidth) * MINI_SIZE;
    const ppy = (playerY / mapHeight) * MINI_SIZE;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FF3030';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }, [tileImageData, playerX, playerY, npcs, portals, mapWidth, mapHeight]);

  return (
    <Pressable onPress={onPress} style={styles.cornerContainer}>
      <View style={[styles.cornerMap, { width: MINI_SIZE, height: MINI_SIZE }]}>
        <canvas
          ref={canvasRef as any}
          width={MINI_SIZE}
          height={MINI_SIZE}
          style={{ width: MINI_SIZE, height: MINI_SIZE, imageRendering: 'pixelated' } as any}
        />
      </View>
      <Text style={styles.cornerLabel}>🗺️</Text>
    </Pressable>
  );
}

function MiniMapCanvasFull({
  tiles, mapWidth, mapHeight, playerX, playerY, npcs, portals, onClose,
}: MiniMapProps & { onClose: () => void }) {
  const MAX_SIZE = 500;
  const aspect = mapWidth / mapHeight;
  const fullW = aspect > 1 ? MAX_SIZE : Math.round(MAX_SIZE * aspect);
  const fullH = aspect > 1 ? Math.round(MAX_SIZE / aspect) : MAX_SIZE;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const tileImageData = useMemo(() => {
    const data = new Uint8ClampedArray(fullW * fullH * 4);
    for (let py = 0; py < fullH; py++) {
      for (let px = 0; px < fullW; px++) {
        const tx = Math.floor((px / fullW) * mapWidth);
        const ty = Math.floor((py / fullH) * mapHeight);
        const idx = ty * mapWidth + tx;
        const tileId = tiles[idx] ?? 0;
        const [r, g, b] = miniRGB(tileId);
        const off = (py * fullW + px) * 4;
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }
    return data;
  }, [tiles, mapWidth, mapHeight, fullW, fullH]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = new ImageData(tileImageData, fullW, fullH);
    ctx.putImageData(imgData, 0, 0);

    // 포탈
    (portals ?? []).forEach((p) => {
      const px = (p.fromX / mapWidth) * fullW;
      const py = (p.fromY / mapHeight) * fullH;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#A070FF';
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (p.label) {
        ctx.fillStyle = '#C0A0FF';
        ctx.font = 'bold 10px sans-serif';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 3;
        ctx.fillText(p.label, px + 6, py + 3);
        ctx.shadowBlur = 0;
      }
    });

    // NPC
    (npcs ?? []).forEach((n) => {
      const nx = (n.x / mapWidth) * fullW;
      const ny = (n.y / mapHeight) * fullH;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFD700';
      ctx.beginPath();
      ctx.arc(nx, ny, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (n.name) {
        ctx.fillStyle = '#FFD700';
        ctx.font = 'bold 10px sans-serif';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 3;
        ctx.fillText(n.name, nx + 6, ny + 3);
        ctx.shadowBlur = 0;
      }
    });

    // 플레이어
    const ppx = (playerX / mapWidth) * fullW;
    const ppy = (playerY / mapHeight) * fullH;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FF3030';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }, [tileImageData, playerX, playerY, npcs, portals, mapWidth, mapHeight, fullW, fullH]);

  return (
    <Pressable style={styles.fullOverlay} onPress={onClose}>
      <Pressable style={styles.fullCard} onPress={(e) => e.stopPropagation()}>
        <View style={styles.fullHeader}>
          <Text style={styles.fullTitle}>🗺️ 전체 지도</Text>
          <Pressable onPress={onClose} style={styles.fullCloseBtn}>
            <Text style={styles.fullCloseBtnText}>✕</Text>
          </Pressable>
        </View>
        <View style={[styles.fullMapContainer, { width: fullW, height: fullH }]}>
          <canvas
            ref={canvasRef as any}
            width={fullW}
            height={fullH}
            style={{ width: fullW, height: fullH, imageRendering: 'pixelated' } as any}
          />
        </View>
        <View style={styles.fullLegend}>
          <LegendDot color="#FF3030" label="플레이어" />
          <LegendDot color="#FFD700" label="NPC" />
          <LegendDot color="#A070FF" label="포탈" />
          <LegendDot color="#C04040" label="건물" />
          <LegendDot color="#306830" label="나무" />
          <LegendDot color="#D8C878" label="길" />
        </View>
      </Pressable>
    </Pressable>
  );
}

// ══════════════════════════════════════════════════
// ── 네이티브 전용: View 최소화 (base64 이미지) ──
// ══════════════════════════════════════════════════

function MiniMapNativeCorner({
  tiles, mapWidth, mapHeight, playerX, playerY, onPress,
}: MiniMapProps & { onPress: () => void }) {
  const MINI_SIZE = 90;

  // 플레이어 위치만 View로 표시, 배경은 단색
  const playerPx = (playerX / mapWidth) * MINI_SIZE;
  const playerPy = (playerY / mapHeight) * MINI_SIZE;

  return (
    <Pressable onPress={onPress} style={styles.cornerContainer}>
      <View style={[styles.cornerMap, { width: MINI_SIZE, height: MINI_SIZE, backgroundColor: '#78A860' }]}>
        {/* 네이티브: 간단한 플레이어 점만 표시 (성능 우선) */}
        <View
          style={{
            position: 'absolute',
            left: playerPx - 2,
            top: playerPy - 2,
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: '#FF3030',
            borderWidth: 1,
            borderColor: '#FFFFFF',
          }}
        />
      </View>
      <Text style={styles.cornerLabel}>🗺️</Text>
    </Pressable>
  );
}

// ══════════════════════════════════════════════════
// ── 공통 컴포넌트 ──
// ══════════════════════════════════════════════════

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

export function MiniMap(props: MiniMapProps) {
  const [fullOpen, setFullOpen] = useState(false);

  if (Platform.OS === 'web') {
    return (
      <>
        <MiniMapCanvasCorner {...props} onPress={() => setFullOpen(true)} />
        {fullOpen && (
          <MiniMapCanvasFull {...props} onClose={() => setFullOpen(false)} />
        )}
      </>
    );
  }

  // 네이티브
  return (
    <>
      <MiniMapNativeCorner {...props} onPress={() => setFullOpen(true)} />
      {/* 네이티브 전체지도는 나중에 Skia Canvas로 구현 가능 */}
    </>
  );
}

const styles = StyleSheet.create({
  cornerContainer: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 100,
    alignItems: 'center',
  },
  cornerMap: {
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: '#0B1020',
    overflow: 'hidden',
  },
  cornerLabel: {
    color: '#B7C0D8',
    fontSize: 10,
    marginTop: 2,
    fontWeight: '700',
  },
  fullOverlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
  },
  fullCard: {
    backgroundColor: '#0E1630',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#223055',
    padding: 16,
    maxWidth: '95%',
    maxHeight: '90%',
    alignItems: 'center',
  },
  fullHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 12,
  },
  fullTitle: {
    color: 'white',
    fontSize: 16,
    fontWeight: '800',
  },
  fullCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1A2B57',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullCloseBtnText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '800',
  },
  fullMapContainer: {
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: '#0B1020',
    overflow: 'hidden',
  },
  fullLegend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 12,
    justifyContent: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    color: '#B7C0D8',
    fontSize: 11,
    fontWeight: '600',
  },
});
