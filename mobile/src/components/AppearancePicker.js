import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText, PressableScale } from './UI';
import { useAppearance } from '../theme/appearance';

const choices = [
  ['system', 'System', 'phone-portrait-outline'],
  ['light', 'Light', 'sunny-outline'],
  ['dark', 'Dark', 'moon-outline'],
];

export default function AppearancePicker() {
  const { C, mode, selectMode } = useAppearance();
  return (
    <View style={styles.group}>
      <AppText variant="section" accessibilityRole="header">Appearance</AppText>
      <View style={styles.options} accessibilityRole="radiogroup">
        {choices.map(([value, label, icon]) => {
          const active = mode === value;
          return (
            <PressableScale key={value} accessibilityRole="radio" aria-checked={active} accessibilityState={{ checked: active }}
              accessibilityLabel={label} onPress={() => selectMode(value)}
              style={[styles.option, { backgroundColor: active ? C.primarySoft : C.surface, borderColor: active ? C.primary : C.border }]}>
              <Ionicons name={icon} size={18} color={active ? C.primaryDark : C.muted} />
              <AppText variant="subhead" color={active ? 'primaryDark' : 'inkSecondary'}>{label}</AppText>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { flexGrow: 1, flexBasis: 74, minHeight: 54, padding: 8, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 12, borderWidth: 1 },
});
