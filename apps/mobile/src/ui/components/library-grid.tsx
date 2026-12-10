import {
  CATALOG_TABLES,
  NOTE_CONFLICT_TABLES,
  getReference,
  listGamesWithOpenConflicts,
} from '@gameplan/storage';
import type { LibraryGridRow, ListLibraryOptions } from '@gameplan/storage';
import { FlashList } from '@shopify/flash-list';
import type { FlashListRef } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLibraryPages } from '@/data/use-library-pages';
import { createScrollFpsMeter, markLibraryInteractive } from '@/data/perf';
import { hideSplash } from '@/data/splash';
import { useQuery } from '@/data/use-query';
import { platformById, platformLabel } from '../platforms';
import { space } from '../theme';
import { CoverCell } from './cover-cell';
import { LoadFailed } from './load-failed';
import { CoverGridSkeleton } from './skeleton';

type Props = {
  filters: Omit<ListLibraryOptions, 'limit' | 'cursor'>;
  header?: ReactElement;
  /** Shown when nothing matches. */
  empty: ReactElement;
  /** Extra room at the end, for a grid pushed over the tab bar down to the home indicator. */
  bottomInset?: number;
  /** Called when a page of results is ready, for timing filter changes. */
  onShown?: () => void;
};

/** The library as a cover grid, paged as the user scrolls. Shared by Library and Archive. */
export const LibraryGrid = ({ filters, header, empty, bottomInset = 0, onShown }: Props) => {
  const { state, loadMore } = useLibraryPages(filters);
  const reference = useQuery(getReference, CATALOG_TABLES, []);
  const known = reference.status === 'ready' ? reference.data.platforms : [];
  const conflicts = useQuery(listGamesWithOpenConflicts, NOTE_CONFLICT_TABLES, []);
  const conflicted = new Set(conflicts.status === 'ready' ? conflicts.data : []);
  const [onScroll] = useState(createScrollFpsMeter);
  const list = useRef<FlashListRef<LibraryGridRow>>(null);
  const filterKey = JSON.stringify(filters);

  // Each filter starts from the top. Scrolled rather than remounted: a
  // remount rebuilt the header too, and the Now Playing shelf above the grid
  // blinked empty on every chip tap.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filterKey]);

  useEffect(() => {
    if (state.status === 'loading') return;
    hideSplash();
    if (state.status !== 'ready') return;
    markLibraryInteractive();
    onShown?.();
  }, [state, onShown]);

  const open = useCallback((gameId: number) => {
    router.push({ pathname: '/game/[id]', params: { id: String(gameId) } });
  }, []);

  if (state.status !== 'ready') {
    return (
      <View style={[styles.placeholder, styles.content]}>
        {header}
        {state.status === 'loading' ? (
          <CoverGridSkeleton />
        ) : (
          <LoadFailed message="Your games couldn’t be read." onRetry={state.retry} />
        )}
      </View>
    );
  }

  return (
    <FlashList
      ref={list}
      // FlashList 2 keeps the visible content's position when its data changes
      // (on by default, meant for chats). On a filter change it held a row's
      // place and left blank rows above the grid. The grid only grows at the
      // end, so it is off.
      maintainVisibleContentPosition={{ disabled: true }}
      data={state.data.rows}
      numColumns={3}
      keyExtractor={(row) => row.id}
      renderItem={({ item }) => {
        const platform = platformById(item.platformId, known);
        return (
          <CoverCell
            row={item}
            onPress={open}
            platform={platform === null ? null : platformLabel(platform)}
            platformName={platform?.name ?? null}
            conflicted={conflicted.has(item.gameId)}
          />
        );
      }}
      onScroll={onScroll}
      onEndReached={loadMore}
      onEndReachedThreshold={1}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      contentContainerStyle={{ ...styles.content, paddingBottom: space.xl + bottomInset }}
    />
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.md },
  placeholder: { flex: 1 },
});
