import { useAppearance, themedStyles } from '../theme/appearance';
import Skeleton from '../components/Skeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList, Modal, Share, ScrollView,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api/client';
import {
  AppText,
  Badge,
  Card,
  Button,
  EmptyState,
  FeatureIcon,
  Input,
  Muted,
  PressableScale,
  Screen,
} from '../components/UI';
import { layout, radius, spacing } from '../theme';

function formatDate(value) {
  if (!value) return 'Recent';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function HistoryCard({ item, onOpen, onMenu }) {
  const { C } = useAppearance();
  const styles = useStyles();
  const isLocal = item.provider === 'mlkit' || item.ocrSource === 'mlkit' || item.recognitionMode === 'local';
  const typeLabel = isLocal ? 'Fast OCR' : item.sourceType === 'image' ? 'Equation' : item.sourceType === 'pdf' ? 'PDF' : 'Document';
  const preview = item.plainText?.trim() || '';
  return <View style={[styles.cardHeader, { borderBottomWidth: 1, borderColor: C.border, paddingVertical: 8 }]}>
    <PressableScale accessibilityLabel={`Open ${item.title || 'scan'}`} onPress={onOpen} style={[styles.cardHeader, { flex: 1, minHeight: 64 }]}>
      <FeatureIcon name={item.favorite ? 'star' : item.sourceType === 'image' ? 'image-outline' : 'document-text-outline'} tone={item.favorite ? 'warning' : 'primary'} />
      <View style={styles.cardHeaderCopy}>
        <AppText variant="headline" numberOfLines={2}>{item.title || 'Untitled scan'}</AppText>
        {preview && !/\\[a-z]+/.test(preview) ? <AppText numberOfLines={1} color="inkSecondary">{preview}</AppText> : null}
        <AppText variant="caption" color="muted">{typeLabel} / {formatDate(item.updatedAt || item.createdAt)}{item.questions?.length ? ` / ${item.questions.length} questions` : ''}</AppText>
      </View>
    </PressableScale>
    <PressableScale accessibilityLabel={`Options for ${item.title || 'scan'}`} onPress={onMenu} style={{ padding: 14 }}><Ionicons name="ellipsis-horizontal" size={20} color={C.ink} /></PressableScale>
  </View>;
}

export default function HistoryScreen({ navigation }) {
  const { C } = useAppearance();
  const styles = useStyles();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('All');
  const [sort, setSort] = useState('date');
  const [selected, select] = useState(null);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const request = React.useRef(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { const timer = setTimeout(() => setDebouncedQuery(query), 300); return () => clearTimeout(timer); }, [query]);
  const load = useCallback(async (refresh = false, nextPage = 1) => {
    const current = ++request.current;
    try {
      refresh ? setRefreshing(true) : setLoading(true);
      setError('');
      const response = await api.get('/scans', { params: { page: nextPage, search: debouncedQuery, type: ({ Images: 'image', PDFs: 'pdf', OCR: 'ocr' })[filter], favorite: filter === 'Starred' || undefined, sort } });
      if (current !== request.current) return;
      setItems(current => nextPage === 1 ? response.data.items || [] : [...current, ...response.data.items]);
      setPage(nextPage); setPages(response.data.pages || 1);
    } catch (loadError) {
      if (current !== request.current) return;
      setError(loadError.response?.data?.error || 'Could not load scan history.');
    } finally {
      if (current !== request.current) return;
      setLoading(false);
      setRefreshing(false);
    }
  }, [debouncedQuery, filter, sort]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  async function update(change) {
    if (saving) return;
    setSaving(true);
    try {
      const path = '/scans/' + selected._id;
      if (change) await api.patch(path, change);
      else await api.delete(path);
      select(null);
      await load();
    } catch { setActionError('Could not update the document. Try again.'); }
    finally { setSaving(false); }
  }

  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter(item => [item.title, item.plainText, item.markdown, ...(item.tags || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(normalized));
  }, [items, query]);

  return (
    <Screen>
      <FlatList
        initialNumToRender={8}
        windowSize={5}
        maxToRenderPerBatch={8}
        data={filteredItems}
        keyExtractor={(item, index) => item._id || item.id || `scan-${item.createdAt || index}`}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={C.primary}
            colors={[C.primary]}
          />
        )}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={(
          <View style={styles.header}>
            <View style={styles.heading}>
              <AppText variant="title">Scan history</AppText>
              <Muted>Find a previous scan and continue editing.</Muted>
            </View>
            <Input
              icon="search-outline"
              placeholder="Search equations, formulas or tags"
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
              {['All','Images','PDFs','OCR','Starred'].map(value => <PressableScale key={value} accessibilityLabel={value} accessibilityState={{ selected: value === filter }} onPress={() => setFilter(value)} style={{ paddingHorizontal: 10, minHeight: 48, justifyContent: 'center', borderBottomWidth: 2, borderColor: value === filter ? C.primary : 'transparent' }}>
                <AppText color={value === filter ? 'primaryDark' : 'muted'}>{value}</AppText></PressableScale>)}
              <Button title={sort === 'date' ? 'Newest first' : 'A to Z'} variant="ghost" size="sm" onPress={() => setSort(sort === 'date' ? 'name' : 'date')} />
              {query ? <Button title="Clear search" variant="ghost" onPress={() => setQuery('')} /> : null}
            </View>
            {error ? (
              <Card tone="warning">
                <AppText variant="bodyStrong" color="warning" selectable>{error}</AppText><Button title="Retry" onPress={() => load()} variant="secondary" />
              </Card>
            ) : null}
          </View>
        )}
        ListFooterComponent={page < pages ? <Button title="Load more scans" loading={loading} onPress={() => load(false, page + 1)} variant="secondary" /> : null}
        ListEmptyComponent={error ? null : loading ? (
          <View style={styles.loader}>
            <Skeleton lines={3} height={94} label="Loading scan history" />
            <Muted>Loading scan history…</Muted>
          </View>
        ) : (
          <EmptyState
            icon={query ? 'search-outline' : 'time-outline'}
            title={query || filter !== 'All' ? 'No matching scans' : 'Your scan history is empty'}
            message={query || filter !== 'All' ? 'Try another keyword or expression snippet.' : 'Equations and documents you scan will be organized here.'}
          />
        )}
        renderItem={({ item }) => (
          <HistoryCard
            item={item}
            onMenu={() => { select(item); setName(item.title || ''); setConfirmDelete(false); setActionError(''); }}
            onOpen={() => navigation.navigate('Result', { scan: item })}
          />
        )}
      />
      {selected && <Modal transparent animationType="fade" onRequestClose={() => !saving && select(null)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: C.overlay }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}><Card style={{ gap: 8 }}>
            <AppText variant="section">{confirmDelete ? 'Delete this document?' : 'Document options'}</AppText>
            {confirmDelete ? <><Muted>{selected.title} will be removed from your library.</Muted><Button title="Delete document" variant="danger" loading={saving} onPress={() => update(null)} /></> : <>
              <Input label="Document title" value={name} onChangeText={setName} />
              <Button title="Save title" disabled={saving || !name.trim() || name.trim() === selected.title} onPress={() => update({ title: name.trim() })} />
              <Button title={selected.favorite ? 'Remove star' : 'Star document'} disabled={saving} variant="secondary" onPress={() => update({ favorite: !selected.favorite })} />
              <Button title="Open editor and exports" variant="secondary" onPress={() => { select(null); navigation.navigate('Result', { scan: selected }); }} />
              <Button title="Share text" variant="ghost" disabled={!selected.plainText} onPress={() => Share.share({ message: selected.plainText }).catch(() => setActionError('Sharing is unavailable.'))} />
              <Button title="Delete" disabled={saving} variant="ghost" onPress={() => setConfirmDelete(true)} /></>}
            {actionError ? <Muted>{actionError}</Muted> : null}
            <Button title="Close" variant="ghost" disabled={saving} onPress={() => select(null)} />
          </Card></ScrollView>
        </View>
      </Modal>}
    </Screen>
  );
}

const useStyles = themedStyles(C => ({
  listContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: layout.maxContent,
    alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.sm,
    paddingBottom: spacing.huge,
  },
  header: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  heading: {
    gap: 2,
  },
  separator: {
    height: spacing.sm,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cardHeaderCopy: {
    flex: 1,
    gap: 3,
  },
  loader: {
    minHeight: 280,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
}));
