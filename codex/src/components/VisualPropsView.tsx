import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { VisualProp } from '../types/ugc';

export function VisualPropsView({ props }: { props: VisualProp[] | undefined }) {
  if (!props || props.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.title}>Visual</Text>
        <Text style={styles.muted}>(none)</Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Visual</Text>
      {props.map((p, idx) => {
        if (p.type === 'MENU') {
          return (
            <View key={idx} style={styles.block}>
              <Text style={styles.blockTitle}>{p.title}</Text>
              {p.lines.map((line, i) => (
                <Text key={i} style={styles.line}>
                  {line}
                </Text>
              ))}
            </View>
          );
        }
        if (p.type === 'DOCUMENT') {
          return (
            <View key={idx} style={styles.block}>
              <Text style={styles.blockTitle}>{p.title}</Text>
              <Text style={styles.line}>{p.body}</Text>
            </View>
          );
        }
        return (
          <View key={idx} style={styles.block}>
            <Text style={styles.blockTitle}>{p.title ?? 'Image'}</Text>
            <Text style={styles.muted}>Image URI: {p.imageUri}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: 1,
    borderColor: '#263660',
    backgroundColor: '#0F1A37',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  title: { color: 'white', fontWeight: '800' },
  muted: { color: '#A9B6DB' },
  block: { gap: 4 },
  blockTitle: { color: '#7FA0FF', fontWeight: '800' },
  line: { color: 'white' },
});
