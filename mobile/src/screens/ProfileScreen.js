import { useAppearance, themedStyles } from '../theme/appearance';
import AppearancePicker from '../components/AppearancePicker';
import React, { useCallback, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, API_BASE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { AppText, Badge, Button, Card, FeatureIcon, Muted, Screen, ScrollScreen, SectionHeader } from '../components/UI';
import Skeleton from '../components/Skeleton';
import { radius, spacing } from '../theme';

function initials(name = '') {
  return (name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('') || 'ML').toUpperCase();
}

function displayDate(value) {
  return value ? new Date(value).toLocaleDateString() : null;
}

function displayPrice(price) {
  if (!Number.isFinite(price?.amount) || !price.currency) return null;
  const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: price.currency });
  const { maximumFractionDigits } = currency.resolvedOptions();
  return currency.format(price.amount / 10 ** maximumFractionDigits);
}

function Usage({ billing }) {
  const { C } = useAppearance();
  const styles = useStyles();
  const trial = billing.trial;
  const ratio = trial.scanLimit > 0 ? Math.min(1, trial.scansUsed / trial.scanLimit) : 0;
  const remaining = trial.expired ? 0 : trial.scansRemaining;
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <AppText variant="headline">Scans and document imports</AppText>
        <Badge tone={remaining <= 1 && !billing.unlimitedAccess ? 'neutral' : 'primary'}
          label={billing.unlimitedAccess ? 'Unlimited' : `${remaining} left`} />
      </View>
      <Muted>{billing.unlimitedAccess ? `${trial.scansUsed} scans used` : `${trial.scansUsed} used of ${trial.scanLimit} • shared allowance`}</Muted>
      {!billing.unlimitedAccess && (
        <View style={styles.track} accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}>
          <View style={[styles.progress, { width: `${ratio * 100}%`, backgroundColor: remaining <= 1 ? C.warning : C.primary }]} />
        </View>
      )}
      {!billing.unlimitedAccess && trial.expiresAt && <Muted>{trial.expired ? 'Free access has ended' : `Valid until ${displayDate(trial.expiresAt)}`}</Muted>}
      {Number.isFinite(billing.usage?.aiActions) && <View style={styles.row}>
        <AppText variant="headline">AI actions used</AppText>
        <AppText variant="bodyStrong">{billing.usage.aiActions}</AppText>
      </View>}
    </Card>
  );
}

export default function ProfileScreen() {
  const styles = useStyles();
  const { user, logout } = useAuth();
  const [billing, setBilling] = useState(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkoutState, setCheckoutState] = useState('');
  const pendingCheckout = useRef(null);
  const openingCheckout = useRef(false);
  const refreshRequest = useRef(null);

  const refresh = useCallback(async () => {
    refreshRequest.current?.abort();
    const controller = new AbortController();
    refreshRequest.current = controller;
    setFailure('');
    try {
      const { data } = await api.get('/billing/status', { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!data?.trial || !Number.isFinite(data.trial.scanLimit)) throw new Error('Usage is unavailable.');
      const supportsHostedCheckout = typeof data.unlimitedAccess === 'boolean';
      setBilling({
        ...data,
        unlimitedAccess: supportsHostedCheckout ? data.unlimitedAccess : (
          user?.role === 'admin' || data.plan === 'institution'
          || (data.subscription?.status === 'active' && Date.parse(data.subscription.currentPeriodEnd) > Date.now())
        ),
        checkoutEnabled: supportsHostedCheckout && data.checkoutEnabled,
      });
      if (data.unlimitedAccess && pendingCheckout.current) {
        pendingCheckout.current = null;
        setCheckoutState('Payment verified. Pro access is active.');
      }
    } catch {
      if (!controller.signal.aborted) setFailure('Could not refresh plan and usage.');
    }
  }, [user?.role]);

  useFocusEffect(useCallback(() => {
    refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    // Returning to a browser tab does not always send a React Native AppState event.
    const onFocus = () => refresh();
    if (typeof window !== 'undefined') window.addEventListener?.('focus', onFocus);
    return () => {
      subscription.remove();
      refreshRequest.current?.abort();
      if (typeof window !== 'undefined') window.removeEventListener?.('focus', onFocus);
    };
  }, [refresh]));

  async function upgrade() {
    if (openingCheckout.current || !billing?.checkoutEnabled || billing.unlimitedAccess) return;
    openingCheckout.current = true;
    const browserTab = Platform.OS === 'web' ? window.open('about:blank', '_blank') : null;
    if (browserTab) browserTab.opener = null;
    setBusy(true);
    try {
      if (!pendingCheckout.current || pendingCheckout.current.until < Date.now()) {
        const { data } = await api.post('/billing/orders', { mobileCheckout: true });
        if (!/^\/api\/billing\/checkout#[A-Za-z0-9_.-]+$/.test(data.checkoutPath || '')) {
          throw new Error('Checkout is unavailable on this server.');
        }
        pendingCheckout.current = { path: data.checkoutPath, until: Date.now() + 14 * 60 * 1000 };
      }
      const url = new URL(pendingCheckout.current.path, API_BASE_URL).toString();
      if (browserTab) browserTab.location.replace(url);
      else if (Platform.OS === 'web') window.location.assign(url);
      else await Linking.openURL(url);
      setCheckoutState('Complete payment in your browser. Return here to check your plan.');
    } catch (error) {
      browserTab?.close();
      setCheckoutState(error.response?.data?.error || error.message || 'Could not open checkout. Try again.');
      refresh();
    } finally {
      openingCheckout.current = false;
      setBusy(false);
    }
  }

  function confirmLogout() {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Sign out of MathLens?')) logout();
      return;
    }
    Alert.alert('Sign out of MathLens?', 'You can sign in again to access your saved scans.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: logout },
    ]);
  }

  const price = displayPrice(billing?.price);
  const plan = billing?.plan === 'institution' ? 'Institution'
    : billing?.unlimitedAccess && billing?.subscription?.status === 'active' ? 'Pro'
    : user?.role === 'admin' ? 'Administrator' : 'Free';
  const validUntil = billing?.unlimitedAccess ? displayDate(billing.subscription?.currentPeriodEnd) : null;

  return (
    <Screen>
      <ScrollScreen contentContainerStyle={styles.scrollContent}>
        <Card style={styles.identity}>
          <View style={styles.avatar}>
            <AppText variant="title" style={styles.avatarText}>{initials(user?.name)}</AppText>
          </View>
          <View style={styles.identityCopy}>
            <AppText variant="title" selectable>{user?.name}</AppText>
            <Muted selectable>{user?.email}</Muted>
            {user?.emailVerified === true && <Badge label="Verified email" icon="checkmark-circle-outline" tone="good" />}
          </View>
        </Card>

        <SectionHeader title="Subscription" />
        {failure && <Card style={styles.card}><Muted>{failure}</Muted><Button title="Refresh plan" onPress={refresh} variant="secondary" /></Card>}
        {!billing && !failure && <Skeleton label="Loading subscription and usage" />}
        {billing && <>
          <Card style={styles.planCard}>
            <View style={styles.row}>
              <View style={styles.planCopy}>
                <AppText variant="section">{plan}</AppText>
                <Muted>{validUntil ? `Access through ${validUntil}` : billing.unlimitedAccess ? 'Unlimited access' : billing.trial.expired ? 'Trial ended' : 'Free trial'}</Muted>
              </View>
              <FeatureIcon name={billing.unlimitedAccess ? 'diamond-outline' : 'layers-outline'} />
            </View>
            {checkoutState && <Muted accessibilityLiveRegion="polite">{checkoutState}</Muted>}
            {pendingCheckout.current && <Button title="Refresh payment status" onPress={refresh} variant="secondary" />}
          </Card>
          {!billing.unlimitedAccess && <Card style={styles.card}>
            <AppText variant="section">Upgrade to Pro</AppText>
            {(billing.checkoutEnabled && price
              ? <>
                <Muted>{price} for one month · no auto-renewal</Muted>
                <Button title="Upgrade to Pro" icon="diamond-outline" loading={busy} disabled={busy} onPress={upgrade} />
              </>
              : <Muted>Checkout is currently unavailable.</Muted>)}
          </Card>}
          <SectionHeader title="Usage" />
          <Usage billing={billing} />
        </>}
        <AppearancePicker />
        {billing && <>
          <SectionHeader title="Compare plans" />
          <Card style={styles.card}>
            <View style={styles.row}><AppText variant="headline">Free</AppText>{plan === 'Free' && <Badge label="Current" />}</View>
            <Muted>{`${billing.freeScanLimit ?? billing.trial.scanLimit} shared scans and document imports on the standard trial. AI tools during the trial.`}</Muted>
            <View style={styles.rule} />
            <View style={styles.row}><AppText variant="headline">Pro</AppText>{plan === 'Pro' && <Badge label="Current" tone="good" />}</View>
            <Muted>Unlimited scans, document imports and AI actions.</Muted>
            {price && <AppText variant="bodyStrong">{price} for one month · no auto-renewal</AppText>}
          </Card>
        </>}
        <SectionHeader title="Account" />
        <Button title="Sign out" icon="log-out-outline" variant="danger" onPress={confirmLogout} />
      </ScrollScreen>
    </Screen>
  );
}

const useStyles = themedStyles(C => ({
  scrollContent: { paddingBottom: spacing.huge, gap: spacing.md },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  identityCopy: { flex: 1, alignItems: 'flex-start', gap: spacing.xxs },
  avatar: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: C.primarySoft },
  avatarText: { color: C.primaryDark },
  planCard: { gap: spacing.md, borderColor: C.primaryLight, backgroundColor: C.primarySoft },
  planCopy: { flex: 1 },
  card: { gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.xxs },
  track: { height: 8, borderRadius: radius.full, overflow: 'hidden', backgroundColor: C.surfaceSecondary },
  progress: { height: '100%', borderRadius: radius.full },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginVertical: spacing.xxs },
}));
