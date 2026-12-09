import { useAppearance } from '../theme/appearance';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { radius, spacing } from '../theme';

export default function Skeleton({ lines = 3, height = 18, label = 'Loading content' }) {
  const { C } = useAppearance();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.7);
  useEffect(() => {
    opacity.value = focused && !reduced ? withRepeat(withTiming(0.35, { duration: 800 }), -1, true) : 0.7;
    return () => cancelAnimation(opacity);
  }, [focused, reduced, opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <View accessible accessibilityLabel={label} accessibilityState={{ busy: true }} style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
    {Array.from({ length: lines }, (_, i) => <Animated.View key={i} style={[{ backgroundColor: C.border || '#DCE3EF', borderRadius: radius.sm || 8, height, width: i === lines - 1 && lines > 1 ? '70%' : '100%' }, animated]} />)}
  </View>;
}
