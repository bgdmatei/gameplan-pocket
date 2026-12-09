import { gameSchema } from '@gameplan/domain';
import {
  LIBRARY_ENTRY_TABLES,
  PENDING_OP_TABLES,
  SYNC_STATE_TABLES,
  countPendingOps,
  getBacklogStats,
  getGenreStats,
  getMostPlayed,
  getRatingStats,
  getStatsSummary,
  getSteamCounts,
  getSyncState,
  listFinishedPerYear,
  listLibraryGrid,
  listPlatformCounts,
} from '@gameplan/storage';
import { seed } from '@gameplan/storage/testing';
import { IMPORT_NODE_ID, tagId } from '@gameplan/sync';
import catalog from '@gameplan/storage/testing/catalog.json';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase, useEraseDatabase } from '@/data/database';
import { authApi, session } from '@/features/account/auth-client';
import { signOut } from '@/features/account/sign-out';
import {
  BUDGETS,
  METRICS,
  getHeapBaseline,
  jsHeapBytes,
  perfSummary,
  resetPerf,
  setHeapBaseline,
} from '@/data/perf';
import type { Metric, Summary } from '@/data/perf';
import { useQuery } from '@/data/use-query';
import { Hero } from '@/ui/components/hero';
import { ImageCard } from '@/ui/components/image-card';
import { PillButton, RoundButton } from '@/ui/components/pill-button';
import { disabledOpacity, minTouchTarget, radius, space, tabularNumbers, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

const TABLES = [...SYNC_STATE_TABLES, ...PENDING_OP_TABLES, ...LIBRARY_ENTRY_TABLES];

const METRIC_LABEL: Record<Metric, string> = {
  coldStart: 'Cold start (JS)',
  search: 'Keystroke → results',
  filter: 'Filter → grid',
  write: 'Edit → saved on screen',
  scrollFps: 'Grid scroll (JS fps)',
  stats: 'Stats read',
};

const round = (value: number): string => String(Math.round(value));

/** "median 12 · worst 31 ms (budget 50, met)", or a note that nothing was measured yet. */
const describe = (metric: Metric, summary: Summary): string => {
  const { limit, unit, better } = BUDGETS[metric];
  if (summary.median === null || summary.worst === null)
    return `not measured (budget ${String(limit)} ${unit})`;
  const met = better === 'lower' ? summary.worst <= limit : summary.worst >= limit;
  return `median ${round(summary.median)} · worst ${round(summary.worst)} ${unit} · ${String(summary.count)} runs (budget ${String(limit)}, ${met ? 'met' : 'MISSED'})`;
};

const megabytes = (bytes: number | null): string =>
  bytes === null ? 'not reported' : `${(bytes / 1_048_576).toFixed(1)} MB`;

/**
 * What the sync engine thinks, and tools for testing on a real phone. Ships in
 * every build until EAS arrives (tasks/plan.md). Never shows note text: the
 * outbox lists field names, not values. Show stats prints library numbers and
 * game names.
 */
const DebugScreen = () => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const adapter = useDatabase();
  const erase = useEraseDatabase();
  const [busy, setBusy] = useState<string | null>(null);
  // Samples live outside React: read them again whenever this screen shows.
  const [, setReadAt] = useState(0);
  // The server's registration of this phone, moved here from Account (#33).
  // The session lives in the keychain, not SQLite, so it's read on focus.
  const [deviceId, setDeviceId] = useState<string | null | undefined>(undefined);
  const [stats, setStats] = useState<[string, unknown][] | null>(null);
  const refresh = useCallback(() => {
    setReadAt(Date.now());
    setStats(null);
    session
      .current()
      .then((current) => setDeviceId(current?.device.id ?? null))
      .catch(() => setDeviceId(undefined));
  }, []);
  useFocusEffect(refresh);
  const summary = perfSummary();
  const heap = jsHeapBytes();
  const baseline = getHeapBaseline();

  const state = useQuery(
    async (db) => ({
      sync: await getSyncState(db),
      pending: await countPendingOps(db),
      empty: (await listLibraryGrid(db, { limit: 1 })).rows.length === 0,
    }),
    TABLES,
    [],
  );
  const info = state.status === 'ready' ? state.data : null;

  const showStats = async (): Promise<void> => {
    setBusy('Reading stats…');
    try {
      setStats([
        ['Summary', await getStatsSummary(adapter, IMPORT_NODE_ID)],
        ['Most played', await getMostPlayed(adapter)],
        ['Genres', await getGenreStats(adapter)],
        ['Finished per year', await listFinishedPerYear(adapter, IMPORT_NODE_ID)],
        ['Backlog', await getBacklogStats(adapter, IMPORT_NODE_ID)],
        ['Platforms', await listPlatformCounts(adapter)],
        ['Rating', await getRatingStats(adapter)],
        ['Steam', await getSteamCounts(adapter)],
      ]);
    } catch (error) {
      setStats([['Failed', error instanceof Error ? error.message : String(error)]]);
    } finally {
      setBusy(null);
    }
  };

  const seedLibrary = async (): Promise<void> => {
    setBusy('Seeding 5,000 games…');
    setStats(null);
    try {
      // Rows only, no ops: a fake library for measuring, never for syncing.
      const games = gameSchema.array().parse(catalog.games);
      await seed(adapter, { catalog: { ...catalog, games }, entries: 5_000, tagId });
    } finally {
      setBusy(null);
    }
  };

  const confirmErase = (): void => {
    Alert.alert(
      'Erase everything on this phone?',
      'Your library, notes and outbox are deleted, and you’re signed out.',
      [
        { text: 'Cancel', style: 'cancel' },
        // Through sign-out, as on Account: an erase that kept the session left a
        // signed-in phone whose fresh database had no owner, so sync never ran
        // and its status stayed hidden (#24, on a real phone).
        {
          text: 'Erase',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy('Erasing…');
              setStats(null);
              try {
                await signOut({ session, api: authApi, erase });
              } catch {
                Alert.alert('Erasing didn’t finish. Try again.');
              } finally {
                setBusy(null);
              }
            })();
          },
        },
      ],
    );
  };

  const row = (label: string, value: string) => (
    <View style={styles.row} key={label}>
      <Text style={[type.subhead, { color: colors.muted }]}>{label}</Text>
      <Text style={[type.subhead, tabularNumbers, { color: colors.text }]} selectable>
        {value}
      </Text>
    </View>
  );

  const action = (label: string, onPress: () => void, enabled = true) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={!enabled || busy !== null}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled || busy !== null }}
      style={[
        styles.action,
        { backgroundColor: colors.surface, borderColor: colors.line },
        (!enabled || busy !== null) && styles.disabled,
      ]}
    >
      <Text style={[type.body, { color: colors.accent }]}>{label}</Text>
    </Pressable>
  );

  const link = (
    href: '/debug/outbox' | '/debug/storage-check' | '/debug/sync-check',
    label: string,
  ) => (
    <Link key={href} href={href} style={[type.body, styles.link, { color: colors.accent }]}>
      {label}
    </Link>
  );

  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingBottom: space.xl + insets.bottom }]}>
      {/* visual-design T3: the new components on real covers, for review. */}
      <Text style={[type.label, { color: colors.muted }]}>COMPONENTS (VISUAL-DESIGN)</Text>
      <View>
        <Hero imageId="co20gb" gameId={5} height={240} />
        <View style={styles.heroButtons}>
          <RoundButton icon="share-outline" label="Share" onPress={() => undefined} />
          <RoundButton icon="heart-outline" label="Favourite" onPress={() => undefined} />
        </View>
        <Text style={[type.display, { color: colors.text }]}>Baldur&apos;s Gate</Text>
      </View>
      <View style={styles.cards}>
        <ImageCard
          imageId="co22nc"
          gameId={4}
          label="Now playing"
          title="Thief"
          caption="PC · 2 days ago"
          width="48%"
          onPress={() => undefined}
        />
        <ImageCard
          imageId="co71yr"
          gameId={6}
          label="Now playing"
          title="Baldur's Gate II: Shadows of Amn"
          width="48%"
          onPress={() => undefined}
        />
      </View>
      <View style={styles.cards}>
        <PillButton
          label="Notes"
          icon="document-text-outline"
          variant="filled"
          onPress={() => undefined}
        />
        <PillButton label="Share" icon="share-outline" onPress={() => undefined} />
      </View>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {row('Device id', deviceId === undefined ? '…' : (deviceId ?? 'not signed in'))}
        {row('Node id', info?.sync.nodeId ?? 'not yet (created at the first edit)')}
        {row('Last clock', info?.sync.hlcLast ?? 'none')}
        {row('Waiting to sync', info === null ? '…' : `${String(info.pending)} ops`)}
      </View>

      <Text style={[type.label, { color: colors.muted }]} accessibilityRole="header">
        PERFORMANCE (T19)
      </Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {METRICS.map((metric) => row(METRIC_LABEL[metric], describe(metric, summary[metric])))}
        {row(
          'JS heap',
          `${megabytes(heap)} now · baseline ${baseline === null ? 'not set' : megabytes(baseline)}${
            heap !== null && baseline !== null ? ` · change ${megabytes(heap - baseline)}` : ''
          }`,
        )}
      </View>
      {action('Refresh numbers', refresh)}
      {action('Reset heap baseline', () => {
        setHeapBaseline();
        refresh();
      })}
      {action('Clear timings', () => {
        resetPerf();
        refresh();
      })}

      {link('/debug/outbox', 'Outbox')}
      {link('/debug/storage-check', 'Run the storage contract')}
      {action('Show stats', () => void showStats())}
      {stats === null ? null : (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {stats.map(([label, value]) => row(label, JSON.stringify(value, null, 1)))}
        </View>
      )}
      {link('/debug/sync-check', 'Sync check: commit one op, then sync with the API')}

      {busy === null ? null : <Text style={[type.subhead, { color: colors.muted }]}>{busy}</Text>}
      {action('Seed 5,000 real games', () => void seedLibrary(), info?.empty === true)}
      {action('Erase all data on this phone', confirmErase)}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  heroButtons: {
    position: 'absolute',
    top: space.md,
    right: space.md,
    flexDirection: 'row',
    gap: space.sm,
  },
  cards: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  page: { padding: space.lg, gap: space.md },
  card: { borderWidth: 1, borderRadius: radius.card, padding: space.md, gap: space.sm },
  row: { gap: 2 },
  link: { paddingVertical: space.sm },
  action: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.small,
    borderWidth: 1,
  },
  disabled: { opacity: disabledOpacity },
});

export default DebugScreen;
