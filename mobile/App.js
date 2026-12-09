import { useFonts } from 'expo-font';
import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/context/AuthContext';
import RootNavigator from './src/navigation/RootNavigator';
import { navigationRef } from './src/navigation/navigationRef';
import { AppearanceProvider, useAppearance } from './src/theme/appearance';

function Navigation() {
  const { C, dark } = useAppearance();
  const navigationTheme = {
    dark,
    colors: {
      primary: C.primary,
      background: C.bg,
      card: C.surface,
      text: C.ink,
      border: C.border,
      notification: C.danger,
    },
    fonts: {
      regular: { fontFamily: 'Inter', fontWeight: '400' },
      medium: { fontFamily: 'Inter', fontWeight: '600' },
      bold: { fontFamily: 'Inter', fontWeight: '700' },
      heavy: { fontFamily: 'Inter', fontWeight: '800' },
    },
  };

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <RootNavigator />
    </NavigationContainer>
  );
}

export default function App() {
  const [ready, error] = useFonts({
    Manrope: require('./assets/fonts/Manrope650.ttf'),
    Inter: require('./assets/fonts/Inter400.ttf'),
    InterStrong: require('./assets/fonts/Inter600.ttf'),
    JetBrainsMono: require('./assets/fonts/JetBrainsMono400.ttf'),
  });
  if (!ready && !error) return null;
  return (
    <SafeAreaProvider>
      <AppearanceProvider><AuthProvider><Navigation /></AuthProvider></AppearanceProvider>
    </SafeAreaProvider>
  );
}
