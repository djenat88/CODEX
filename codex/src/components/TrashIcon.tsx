import React from 'react';
import { StyleSheet, View } from 'react-native';

export function TrashIcon(props: { size?: number; color?: string }) {
  const size = props.size ?? 18;
  const color = props.color ?? '#FFFFFF';

  // Simple pixel-ish trash can using blocks (works on web/native, no assets needed)
  const u = Math.max(1, Math.floor(size / 6));

  return (
    <View style={[styles.root, { width: u * 6, height: u * 6 }]}>
      {/* Lid */}
      <View style={[styles.row, { height: u }]}>
        <View style={{ width: u, height: u, backgroundColor: 'transparent' }} />
        <View style={{ width: u * 4, height: u, backgroundColor: color, borderRadius: 1 }} />
        <View style={{ width: u, height: u, backgroundColor: 'transparent' }} />
      </View>
      {/* Handle */}
      <View style={[styles.row, { height: u }]}>
        <View style={{ width: u * 2, height: u, backgroundColor: 'transparent' }} />
        <View style={{ width: u * 2, height: u, backgroundColor: color, borderRadius: 1 }} />
        <View style={{ width: u * 2, height: u, backgroundColor: 'transparent' }} />
      </View>
      {/* Body */}
      <View style={[styles.body, { borderColor: color, borderWidth: u }]}>
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-evenly' }}>
          <View style={{ width: u, height: '100%', backgroundColor: color, opacity: 0.35 }} />
          <View style={{ width: u, height: '100%', backgroundColor: color, opacity: 0.35 }} />
          <View style={{ width: u, height: '100%', backgroundColor: color, opacity: 0.35 }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { justifyContent: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center' },
  body: {
    flex: 1,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    overflow: 'hidden',
    marginTop: 1,
  },
});
