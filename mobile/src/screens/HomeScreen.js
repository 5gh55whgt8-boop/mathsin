import { useAppearance, themedStyles } from '../theme/appearance';
import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, describeApiFailure, flushPendingLocalScans } from '../api/client';
import Skeleton from '../components/Skeleton';
import { AppText, Brand, PressableScale, ScrollScreen } from '../components/UI';
import { useAuth } from '../context/AuthContext';
import { layout, spacing } from '../theme';



const ink = '#17233A';
const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });

function greeting(date) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function scanTime(value, today) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((today - date) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return date.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric',
    ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}

function ScanRow({ scan, today, onPress, divider }) {
  const { C } = useAppearance();
  const styles = useStyles();
  const equation = scan.sourceType === 'image';
  const kind = equation ? 'Equation' : scan.sourceType === 'pdf' ? 'PDF' : 'Document';
  const title = scan.title?.trim() || 'Untitled scan';
  const snippet = (scan.plainText || scan.markdown || scan.latex || '').trim().replace(/\s+/g, ' ');
  const details = [kind, scanTime(scan.updatedAt || scan.createdAt, today)].filter(Boolean).join('  ·  ');
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`Open ${title}`}
      accessibilityHint={details} style={[styles.row, divider && styles.rowDivider]}>
      <View style={[styles.fileIcon, equation ? styles.equationIcon : styles.documentIcon]}>
        <Ionicons name={equation ? 'calculator-outline' : 'document-text-outline'}
          size={22} color={equation ? C.primaryDark : C.warning} />
      </View>
      <View style={styles.rowCopy}>
        <AppText variant="headline" numberOfLines={2}>{title}</AppText>
        {snippet ? <AppText color="inkSecondary" numberOfLines={1} style={styles.snippet}>{snippet}</AppText> : null}
        <AppText variant="caption" color="muted">{details}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={C.muted} />
    </PressableScale>
  );
}

export default function HomeScreen({ navigation }) {
  const { C } = useAppearance();
  const styles = useStyles();
  const { user } = useAuth();
  const { fontScale } = useWindowDimensions();
  const [recentScans, setRecentScans] = useState([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [tool, setTool] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const today = new Date();
  const firstName = user?.name?.trim().split(/\s+/)[0];
  const showIllustration = fontScale < 1.4;

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    async function loadRecentScans() {
      setRecentLoading(true);
      setRecentError('');
      try {
        const { data } = await api.get('/scans', { params: { limit: 5 }, signal: controller.signal });
        if (!controller.signal.aborted) setRecentScans(Array.isArray(data.items) ? data.items.slice(0, 5) : []);
      } catch (error) {
        if (!controller.signal.aborted) setRecentError(describeApiFailure(error, 'Recent scans'));
      } finally {
        if (!controller.signal.aborted) setRecentLoading(false);
      }
    }
    loadRecentScans();
    return () => controller.abort();
  }, [retryCount]));

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <ScrollScreen contentInsetAdjustmentBehavior="never" contentContainerStyle={styles.content}>
        <View style={styles.masthead}>
          <Brand compact />
          <PressableScale accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} style={{ padding: 12, marginLeft: 'auto' }}>
            <Ionicons name="person-circle-outline" color={C.primary} size={24} />
          </PressableScale>
          <AppText variant="subhead" color="inkSecondary" style={styles.date}>
            {today.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
          </AppText>
        </View>

        <AppText accessibilityRole="header" variant="display" style={styles.greeting}>
          {greeting(today)}{firstName ? `, ${firstName}` : ''}.
        </AppText>

        <PressableScale accessibilityLabel="Open scanner" accessibilityHint="Choose a photo, camera, or document."
          onPress={() => navigation.navigate('Scan')} style={styles.scanCard}>
          <LinearGradient colors={['#242046', '#433987', '#594BB2']}
            start={{ x: 0, y: 0.25 }} end={{ x: 1, y: 0.85 }} style={styles.scanSurface}>
            <View style={styles.scanIntro}>
              <View style={styles.scanCopy}>
                <AppText variant="title" color="white" style={styles.scanTitle}>Scan a problem</AppText>
                <AppText color="#E6ECFF" style={styles.scanDetail}>
                  Photograph an equation or import a worksheet.
                </AppText>
              </View>
              {showIllustration && (
                <View style={styles.figure} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Image source={require('../../assets/home-graph.png')} contentFit="contain" style={styles.graph} />
                </View>
              )}
            </View>
            <View style={styles.scanAction}>
              <Ionicons name="scan-outline" size={20} color={ink} />
              <AppText variant="headline" color={ink} style={styles.actionLabel}>Open scanner</AppText>
              <Ionicons name="arrow-forward" size={18} color={ink} />
            </View>
          </LinearGradient>
        </PressableScale>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {[['ai-camera','Camera','camera-outline'],['document','Import','document-outline'],['ai-upload','Gallery','images-outline'],['quick-upload','Fast OCR','text-outline'],['create-pdf','Make PDF','copy-outline']].map(([key,label,icon]) => (
            <PressableScale key={key} accessibilityLabel={label} onPress={() => navigation.navigate('Scan', { source: key })}
              style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, gap: 4, borderRadius: 10, backgroundColor: C.surface }}>
              <Ionicons name={icon} size={19} color={C.primary} /><AppText variant="caption">{label}</AppText>
            </PressableScale>
          ))}
        </View>
        <View style={styles.recentSection}>
          <View style={styles.sectionHeader}>
            <AppText accessibilityRole="header" variant="title" style={styles.sectionTitle}>Recent scans</AppText>
            <PressableScale accessibilityLabel="View library" style={styles.historyLink}
              onPress={() => navigation.navigate('History')}>
              <AppText variant="subhead" color="primaryDark">View library</AppText>
              <Ionicons name="arrow-forward" size={15} color={C.primaryDark} />
            </PressableScale>
          </View>
          {recentError ? (
            <View style={styles.message}>
              <AppText variant="bodyStrong" accessibilityRole="alert">{recentError}</AppText>
              <PressableScale onPress={() => setRetryCount(count => count + 1)} accessibilityLabel="Retry" style={styles.retry}>
                <Ionicons name="refresh-outline" size={18} color={C.primaryDark} />
                <AppText variant="headline" color="primaryDark">Retry</AppText>
              </PressableScale>
            </View>
          ) : recentScans.length ? (
            <View style={styles.list}>
              {recentScans.map((scan, index) => (
                <ScanRow key={scan._id || scan.id || index} scan={scan} today={today} divider={index > 0}
                  onPress={() => navigation.navigate('Result', { scan })} />
              ))}
            </View>
          ) : recentLoading ? <Skeleton lines={2} height={45} label="Loading recent scans" /> : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="file-tray-outline" size={26} color={C.inkSecondary} />
              </View>
              <View style={styles.rowCopy}>
                <AppText variant="headline">No scans recorded yet</AppText>
                <AppText variant="subhead" color="inkSecondary">Your first scan will appear here.</AppText>
              </View>
            </View>
          )}
        </View>
        <View style={styles.recentSection}>
          <AppText variant="title">Math tools</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['Solve','Explain','Check'].map(label => <PressableScale accessibilityLabel={label} key={label} onPress={() => setTool(tool === label ? null : label)} style={styles.historyLink}><AppText color="primaryDark">{label}</AppText></PressableScale>)}
            <PressableScale accessibilityLabel="Sync saved scans" disabled={syncing} style={styles.historyLink} onPress={async () => {
              setSyncing(true);
              try { await flushPendingLocalScans(); setRetryCount(n => n + 1); }
              catch (error) { setRecentError(describeApiFailure(error, 'Sync')); }
              finally { setSyncing(false); }
            }}><AppText color="primaryDark">{syncing ? 'Syncing...' : 'Sync'}</AppText></PressableScale>
          </View>
          {tool && <View><AppText variant="headline">{recentScans.length ? 'Choose a recent scan' : 'Scan a problem to use this tool.'}</AppText>
            {recentScans.map(scan => <ScanRow key={scan._id} scan={scan} today={today} onPress={() => navigation.navigate('Result', { scan, tool: tool.toLowerCase() })} />)}
            <PressableScale style={styles.historyLink} onPress={() => navigation.navigate(recentScans.length ? 'History' : 'Scan')}><AppText color="primaryDark">{recentScans.length ? 'Browse all documents' : 'Open scanner'}</AppText></PressableScale>
          </View>}
        </View>
      </ScrollScreen>
    </SafeAreaView>
  );
}

const useStyles = themedStyles(C => ({
  screen: { flex: 1, backgroundColor: C.bg },
  content: {
    paddingHorizontal: spacing.lg, paddingTop: 0, paddingBottom: spacing.xxl, gap: 0,
    maxWidth: 640,
  },
  masthead: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    gap: spacing.xs, paddingVertical: spacing.md, borderBottomColor: C.border, borderBottomWidth: 1,
  },
  date: { fontVariant: ['tabular-nums'] },
  greeting: {
    fontFamily: 'Manrope', fontWeight: '400', fontSize: 33, lineHeight: 41,
    letterSpacing: -0.8, color: C.ink, marginTop: spacing.lg, marginBottom: spacing.md,
  },
  scanCard: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#203A80' },
  scanSurface: { padding: spacing.lg, overflow: 'hidden', borderRadius: 20, gap: spacing.sm },
  scanIntro: { flexDirection: 'row', alignItems: 'center', minHeight: 124 },
  scanCopy: { flex: 1, minWidth: 0, maxWidth: 340, gap: spacing.xs },
  scanTitle: { fontSize: 29, lineHeight: 32, fontWeight: '700', letterSpacing: -0.7 },
  scanDetail: { maxWidth: 224, fontSize: 14, lineHeight: 20 },
  figure: { width: '42%', maxWidth: 170, alignSelf: 'stretch', justifyContent: 'center' },
  graph: { position: 'absolute', width: '118%', height: '122%', right: -13, top: '-8%' },
  scanAction: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    minHeight: layout.touchTarget, borderRadius: 12, gap: spacing.xs,
    backgroundColor: '#F2EFFF', paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
  },
  actionLabel: { flexShrink: 1 },
  recentSection: { marginTop: spacing.xl },
  sectionHeader: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    gap: spacing.xs, marginBottom: spacing.xs,
  },
  sectionTitle: { fontFamily: 'Manrope', fontWeight: '400', fontSize: 25, lineHeight: 32, color: C.ink },
  historyLink: {
    flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: layout.touchTarget,
    justifyContent: 'center', paddingHorizontal: 2,
  },
  list: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  fileIcon: { width: 42, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  equationIcon: { backgroundColor: C.primarySoft },
  documentIcon: { backgroundColor: C.warningSoft },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  snippet: { fontSize: 13, lineHeight: 18 },
  empty: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'center', padding: spacing.md,
    backgroundColor: C.surfaceSecondary, borderRadius: 14,
  },
  emptyIcon: { width: 42, alignItems: 'center' },
  message: { alignItems: 'flex-start', gap: 4, padding: spacing.md, borderRadius: 14, backgroundColor: C.warningSoft },
  retry: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
}));
