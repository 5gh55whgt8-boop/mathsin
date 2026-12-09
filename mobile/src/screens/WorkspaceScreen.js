import { useAppearance, themedStyles } from '../theme/appearance';
import Skeleton from '../components/Skeleton';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import {
  AnimatedCard,
  AppText,
  Badge,
  Card,
  Button,
  FeatureIcon,
  Muted, PressableScale,
  Screen,
  ScrollScreen,
  SectionHeader,
} from '../components/UI';
import { radius, spacing } from '../theme';

const statDefinitions = [
  ['scans', 'Total Scans', 'scan-outline', 'primary'],
  ['favorites', 'Starred Formulas', 'star-outline', 'warning'],
  ['questions', 'Problems Identified', 'help-circle-outline', 'primary'],
  ['aiActions', 'AI Solves & Steps', 'sparkles-outline', 'primary'],
];

export default function WorkspaceScreen({ navigation }) {
  const styles = useStyles();
  const { C } = useAppearance();
  const [activeDay, setActiveDay] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const { width } = useWindowDimensions();
  const twoColumns = width >= 340;

  const load = useCallback(async () => {
    try {
      setError('');
      const response = await api.get('/workspace/stats');
      setStats(response.data);
    } catch (loadError) {
      setError(loadError.response?.data?.error || 'Could not refresh workspace metrics.');
    }
  }, []);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const valueFor = key => key === 'aiActions' ? stats?.usage?.aiActions || 0 : stats?.[key] || 0;

  return (
    <Screen>
      <ScrollScreen contentContainerStyle={styles.scrollContent}>
        <View style={styles.heading}>
          <AppText variant="title">Workspace Analytics</AppText>
          <Muted>Your scans, saved formulas, and solved problems.</Muted>
        </View>



        {!stats && !error ? (
          <Card style={styles.loadingCard}>
            <Skeleton lines={4} height={44} label="Loading workspace statistics" />
            <Muted>Aggregating workspace statistics…</Muted>
          </Card>
        ) : null}

        {error ? (
          <Card tone="warning">
            <AppText variant="bodyStrong" color="warning" selectable>{error}</AppText><Button title="Retry" onPress={load} variant="secondary" />
          </Card>
        ) : null}

        {stats ? (
          <View style={styles.statsGrid}>
            {statDefinitions.map(([key, label, icon, tone], index) => (
              <AnimatedCard
                key={key}
                delay={index * 40}
                style={[styles.statWrap, twoColumns && styles.statWrapTwo]}
              >
                <View style={styles.statCardInner}>
                  <View style={styles.statCardTop}>
                    <FeatureIcon name={icon} tone={tone} size={38} />
                    <Muted style={styles.statLabel}>{label}</Muted>
                  </View>
                  <AppText variant="display" style={styles.statNumber} selectable>
                    {valueFor(key).toLocaleString()}
                  </AppText>
                </View>
              </AnimatedCard>
            ))}
          </View>
        ) : null}

        {stats && <Card style={{ gap: 12 }}>
          <AppText variant="section">Scans this week</AppText>
          {stats.activity?.some(day => day.count > 0) ? <>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
              {stats.activity.map(day => <PressableScale key={day.date} accessibilityLabel={`${day.date}: ${day.count} scans`} onPress={() => setActiveDay(day.date)}
                style={{ flex: 1, alignItems: 'center', gap: 6, minHeight: 48, justifyContent: 'flex-end' }}>
                <View style={{ width: '54%', borderRadius: 4, height: Math.max(2, day.count / Math.max(...stats.activity.map(d => d.count)) * 72), backgroundColor: day.date === activeDay ? C.primaryDark : C.primary }} />
                <AppText variant="caption">{day.date.slice(-2)}</AppText>
              </PressableScale>)}
            </View>
            <Muted>{activeDay ? `${activeDay} / ${stats.activity.find(d => d.date === activeDay)?.count ?? 0} scans (UTC)` : 'Select a day to see its scan count (UTC).'}</Muted>
          </> : <Muted>{stats.activity ? 'No scans in the last seven days.' : 'Daily activity is unavailable.'}</Muted>}
          <Button title="Browse library" variant="secondary" onPress={() => navigation.navigate('History')} />
        </Card>}
      </ScrollScreen>
    </Screen>
  );
}

const useStyles = themedStyles(C => ({
  scrollContent: {
    paddingBottom: spacing.huge,
    gap: spacing.lg,
  },
  heading: {
    gap: 2,
  },
  loadingCard: {
    minHeight: 110,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.md,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statWrap: {
    width: '100%',
  },
  statWrapTwo: {
    flex: 1,
    minWidth: 150,
  },
  statCardInner: {
    gap: spacing.sm,
  },
  statCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  statLabel: {
    flex: 1,
    fontSize: 12,
  },
  statNumber: {
    fontSize: 30,
    lineHeight: 34,
    color: C.ink,
    fontVariant: ['tabular-nums'],
  },
}));
