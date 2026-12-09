import React, { useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Button } from './UI';

export default function CaptureCamera({ close, accept, gallery, systemCamera }) {
  const camera = useRef(null);
  const lock = useRef(false);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState('');
  async function capture() {
    if (!ready || lock.current) return;
    lock.current = true;
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.85 });
      if (photo?.uri) accept(photo);
    } catch { setError('Could not take the photo. Try the device camera.'); }
    finally { lock.current = false; }
  }
  return <Modal onRequestClose={close} animationType="fade">
    <View style={styles.screen}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" flash={flash ? 'on' : 'off'}
        onCameraReady={() => setReady(true)} onMountError={() => setError('Camera preview unavailable.')} />
      <SafeAreaView style={styles.controls}>
        <View style={styles.row}><Button title="Close" variant="dark" onPress={close} /><Button title={flash ? 'Flash on' : 'Flash off'} variant="dark" onPress={() => setFlash(!flash)} /></View>
        <View pointerEvents="none" style={styles.frame} />
        <View style={styles.panel}><AppText color="white">{error || 'Fit the problem inside the frame.'}</AppText>
          <View style={styles.row}><Button title="Gallery" variant="dark" onPress={gallery} />
            {error ? <Button title="Device camera" onPress={systemCamera} /> : <Button title="Capture" icon="camera" disabled={!ready} onPress={capture} />}</View>
        </View>
      </SafeAreaView>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101426' },
  controls: { flex: 1, justifyContent: 'space-between', padding: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  frame: { height: '42%', marginHorizontal: 12, borderRadius: 16, borderColor: '#DDD8FF', borderWidth: 2 },
  panel: { padding: 16, backgroundColor: '#131827', gap: 12, borderRadius: 16 },
});
