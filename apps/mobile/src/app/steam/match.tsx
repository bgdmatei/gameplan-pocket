import { CATALOG_LIMITS } from '@gameplan/contracts';
import { CATALOG_TABLES, getReference, searchGames } from '@gameplan/storage';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@/data/use-query';
import { mergeSearch } from '@/features/search/merge';
import { useRemoteSearch } from '@/features/search/use-remote-search';
import { steamApi } from '@/features/steam/steam-client';
import { EmptyState } from '@/ui/components/empty-state';
import { GameRowsSkeleton } from '@/ui/components/skeleton';
import { SearchField } from '@/ui/components/search-field';
import { GameRow } from '@/ui/components/game-row';
import { useToast } from '@/ui/components/toast';
import { SESSION_ENDED, releaseYear } from '@/ui/labels';
import { platformRowFields } from '@/ui/platforms';
import { displayMaxScale, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

const MatchScreen = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ appId?: string; name?: string }>();
  const appId = Number(params.appId);
  const steamName = typeof params.name === 'string' ? params.name : '';
  const valid = Number.isSafeInteger(appId) && appId > 0 && steamName !== '';
  const [text, setText] = useState(steamName.slice(0, CATALOG_LIMITS.queryMaxLength));
  const matching = useRef(false);

  useEffect(() => {
    if (valid) return;
    if (router.canGoBack()) router.back();
    else router.replace('/steam/unmatched');
  }, [valid]);

  const query = text.trim().replace(/\s+/g, ' ');
  const searching = query.length >= CATALOG_LIMITS.queryMinLength;
  const local = useQuery(
    (db) => (searching ? searchGames(db, query, { limit: 30 }) : Promise.resolve([])),
    CATALOG_TABLES,
    [query],
  );
  const reference = useQuery(getReference, CATALOG_TABLES, []);
  const known = reference.status === 'ready' ? reference.data.platforms : [];
  const remote = useRemoteSearch(searching ? query : null);
  const merged = mergeSearch(local.status === 'ready' ? local.data : [], remote);
  const rows = searching
    ? merged.rows.map(({ game }) => ({
        gameId: game.id,
        name: game.name,
        coverImageId: game.coverImageId,
        releaseYear: releaseYear(game.firstReleaseDate),
        ...platformRowFields(game.platformIds, known),
      }))
    : [];

  const match = async (gameId: number): Promise<void> => {
    if (matching.current || !valid) return;
    matching.current = true;
    const chosen = await steamApi.choose(appId, { gameId });
    if (chosen.kind === 'ok') {
      const name = rows.find((row) => row.gameId === gameId)?.name ?? steamName;
      toast.show(`${name} added from Steam.`, 'success');
      router.back();
      return;
    }
    if (chosen.kind === 'not_found') {
      router.back();
      return;
    }
    matching.current = false;
    toast.show(
      chosen.kind === 'signed_out' ? SESSION_ENDED : 'Matching didn’t work. Try again.',
      'problem',
    );
  };

  const loading = searching && (local.status === 'loading' || remote.kind === 'waiting');

  const empty = !searching
    ? { icon: 'search' as const, message: 'Search the catalog for this game.' }
    : { icon: 'help-circle-outline' as const, message: `No games match “${query}”.` };

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => String(row.gameId)}
      renderItem={({ item }) => <GameRow {...item} onPress={(gameId) => void match(gameId)} />}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingTop: space.lg, paddingBottom: space.xl + insets.bottom }}
      ListHeaderComponent={
        <View style={styles.head}>
          <Text
            maxFontSizeMultiplier={displayMaxScale}
            style={[type.display, { color: colors.text }]}
            accessibilityRole="header"
          >
            Match
          </Text>
          <SearchField
            value={text}
            onChangeText={setText}
            accessibilityLabel="Search the catalog"
          />
        </View>
      }
      ListEmptyComponent={loading ? <GameRowsSkeleton /> : <EmptyState {...empty} />}
    />
  );
};

const styles = StyleSheet.create({
  head: { paddingHorizontal: space.lg, marginBottom: space.md, gap: space.md },
});

export default MatchScreen;
