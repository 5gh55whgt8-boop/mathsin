import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { lightColors, darkColors } from './index';

const Context = createContext(null);
const key = '@mathlens/appearance';

export function AppearanceProvider({ children }) {
  const system = useColorScheme();
  const [mode, setMode] = useState('system');
  const selected = useRef(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key).then(saved => {
      if (active && !selected.current && ['dark', 'light', 'system'].includes(saved)) setMode(saved);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  function selectMode(value) {
    selected.current = true;
    setMode(value);
    AsyncStorage.setItem(key, value).catch(() => {});
  }
  const dark = (mode === 'system' ? system : mode) === 'dark';
  return <Context.Provider value={{ C: dark ? darkColors : lightColors, dark, mode, selectMode }}>{children}</Context.Provider>;
}

export function useAppearance() {
  return useContext(Context);
}

export function themedStyles(create) {
  const light = StyleSheet.create(create(lightColors));
  const dark = StyleSheet.create(create(darkColors));
  return function useStyles() {
    return useAppearance().dark ? dark : light;
  };
}
