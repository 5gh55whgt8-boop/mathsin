import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
const key = 'mathlens.session.token';
export async function getToken() {
  if (Platform.OS === 'web') return AsyncStorage.getItem('token');
  const secure = await SecureStore.getItemAsync(key);
  if (secure) return secure;
  const legacy = await AsyncStorage.getItem('token');
  if (legacy) { await SecureStore.setItemAsync(key, legacy); await AsyncStorage.removeItem('token'); }
  return legacy;
}
export async function setToken(token) {
  if (Platform.OS === 'web') return AsyncStorage.setItem('token', token);
  await SecureStore.setItemAsync(key, token);
  await AsyncStorage.removeItem('token');
}
export async function clearToken() {
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(key);
  await AsyncStorage.removeItem('token');
}
