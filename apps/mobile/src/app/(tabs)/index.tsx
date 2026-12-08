import {
  LIBRARY_ENTRY_TABLES,
  SYNC_STATE_TABLES,
  getSyncState,
  hasSteamGames,
} from '@gameplan/storage';
import type { StorageAdapter } from '@gameplan/storage';
import { IMPORT_NODE_ID } from '@gameplan/sync';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { startTimer } from '@/data/perf';
import { useDatabase } from '@/data/database';
import { useQuery } from '@/data/use-query';
import { ImportBanner } from '@/features/steam/import-banner';
import { refreshSteamLink } from '@/features/steam/steam-link-state';
import { NowPlayingShelf } from '@/features/library/now-playing-shelf';
import { DEFAULT_GRID_STATUS, FilterBar } from '@/ui/components/filter-bar';
import type { LibraryFilters } from '@/ui/components/filter-bar';
import { LibraryGrid } from '@/ui/components/library-grid';
import { STATUS_LABEL } from '@/ui/labels';
import { RoundButton } from '@/ui/components/pill-button';
import { SyncStatusButton } from '@/features/sync/sync-status';
import { useSyncsHere } from '@/features/sync/use-syncs-here';
import { useTabBarSpace } from '@/ui/components/tab-bar';
import { displayMaxScale, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

const showsSteam = async (adapter: StorageAdapter): Promise<boolean> =>
  (await getSyncState(adapter)).steamLinked || (await hasSteamGames(adapter));

const emptyText = ({ status, steam }: LibraryFilters): string => {
  if (steam === true) return 'No Steam games yet. They arrive here as the import runs.';
  return status === undefined
    ? 'No favourites yet. Turn on Favourite on a game to keep it here.'
    : `Nothing in ${STATUS_LABEL[status]} yet. Find a game in Search, or change a game’s status.`;
};

const gridFilters = ({ steam, ...filters }: LibraryFilters) => ({
  ...filters,
  releasedBy: endOfThisYear(),
  ...(steam === true
    ? { ownedOnSteam: true }
    : filters.favourite !== true && { hideUnsortedFrom: IMPORT_NODE_ID }),
});

const STEAM_TABLES = [...SYNC_STATE_TABLES, ...LIBRARY_ENTRY_TABLES];

/** Newest release counts from this year: a game due next year isn't "newest" yet. */
const endOfThisYear = (): string => `${String(new Date().getFullYear())}-12-31`;

/**
 * Its own component: the sign-in state follows every sync event, which would
 * otherwise re-render the whole Library screen (review).
 */
const AccountButton = () => {
  // Not signed in (or signed out by an erase): a dot says so (owner,
  // 2026-11-13). Unknown while first read, so it never flashes.
  const signedOut = useSyncsHere() === false;
  return (
    <RoundButton
      icon="person-outline"
      label={signedOut ? 'Account, not signed in' : 'Account'}
      badge={signedOut}
      onPress={() => router.push('/account')}
    />
  );
};

const LibraryFilterBar = ({
  filters,
  onChange,
}: {
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
}) => {
  const steamQuery = useQuery(showsSteam, STEAM_TABLES, []);
  const steam = steamQuery.status === 'ready' && steamQuery.data;
  const steamGone = steamQuery.status === 'ready' && !steamQuery.data;
  const lostSteam = steamGone && filters.steam === true;
  useEffect(() => {
    if (!lostSteam) return;
    const next = { ...filters, status: DEFAULT_GRID_STATUS };
    delete next.steam;
    onChange(next);
  }, [lostSteam, filters, onChange]);
  return <FilterBar filters={filters} onChange={onChange} steam={steam} />;
};

const LibraryScreen = () => {
  const adapter = useDatabase();
  useFocusEffect(
    useCallback(() => {
      refreshSteamLink(adapter).catch(() => undefined);
    }, [adapter]),
  );
  const { colors } = useTheme();
  const tabBarSpace = useTabBarSpace();
  const [filters, setFilters] = useState<LibraryFilters>({
    status: DEFAULT_GRID_STATUS,
    sort: 'released',
  });
  // Times a filter change until its first page is on screen (T19).
  const filterTimer = useRef<(() => void) | null>(null);
  const changeFilters = (next: LibraryFilters) => {
    filterTimer.current = startTimer('filter');
    setFilters(next);
  };
  const onShown = useCallback(() => {
    filterTimer.current?.();
    filterTimer.current = null;
  }, []);

  return (
    <SafeAreaView edges={['top']} style={styles.page}>
      <View style={styles.head}>
        <Text
          maxFontSizeMultiplier={displayMaxScale}
          style={[type.display, { color: colors.text }]}
          accessibilityRole="header"
        >
          Library
        </Text>
        <View style={styles.actions}>
          <SyncStatusButton />
          <AccountButton />
          <RoundButton
            icon="archive-outline"
            label="Archive"
            onPress={() => router.push('/archive')}
          />
          <RoundButton
            icon="construct-outline"
            label="Debug"
            onPress={() => router.push('/debug')}
          />
        </View>
      </View>

      <LibraryGrid
        bottomInset={tabBarSpace}
        onShown={onShown}
        filters={gridFilters(filters)}
        // Scrolls away with the grid, so the covers get the whole screen.
        header={
          <View style={styles.header}>
            <NowPlayingShelf />
            <LibraryFilterBar filters={filters} onChange={changeFilters} />
            {filters.steam === true ? <ImportBanner /> : null}
          </View>
        }
        empty={
          <View style={styles.empty}>
            <Text style={[type.body, { color: colors.muted }]}>{emptyText(filters)}</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  actions: { flexDirection: 'row', gap: space.sm },
  // Out to the screen edges: the grid's own inset would double the shelf's.
  header: { marginHorizontal: -space.md, paddingBottom: space.sm },
  empty: { padding: space.lg },
});

export default LibraryScreen;
