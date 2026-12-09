import { IMPORT_NODE_ID } from '@gameplan/sync';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { startTimer } from '@/data/perf';
import { useQuery } from '@/data/use-query';
import {
  formatCount,
  formatDuration,
  formatHoursFigure,
  formatPercent,
  formatStars,
} from '@/features/stats/format';
import { LIBRARY_STATS_TABLES, readStats } from '@/features/stats/read-stats';
import type { LibraryStats } from '@/features/stats/read-stats';
import {
  Bars,
  Highlights,
  StatLine,
  StatsSection,
  StatsSkeleton,
  Totals,
} from '@/features/stats/stats-sections';
import type { Bar } from '@/features/stats/stats-sections';
import { EmptyState } from '@/ui/components/empty-state';
import { LoadFailed } from '@/ui/components/load-failed';
import { PillButton } from '@/ui/components/pill-button';
import { waitingFor } from '@/ui/labels';
import { platformById, platformLabel } from '@/ui/platforms';
import { displayMaxScale, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

const NO_PLATFORM = 'No platform';

const openGame = (gameId: number): void => {
  router.push({ pathname: '/game/[id]', params: { id: String(gameId) } });
};

const genreBars = ({ genres }: LibraryStats): Bar[] => [
  ...genres.top
    .filter((genre) => genre.minutes > 0)
    .map((genre) => ({
      key: String(genre.id),
      label: genre.name,
      value: genre.minutes,
      shown: formatDuration(genre.minutes),
    })),
  ...(genres.otherMinutes === null || genres.otherMinutes === 0
    ? []
    : [
        {
          key: 'other',
          label: 'Other',
          value: genres.otherMinutes,
          shown: formatDuration(genres.otherMinutes),
          other: true,
        },
      ]),
];

const platformBars = ({ platforms, knownPlatforms }: LibraryStats): Bar[] => {
  const named: Bar[] = [];
  let unnamed = 0;
  for (const { platformId, games } of platforms) {
    const platform = platformById(platformId, knownPlatforms);
    if (platform === null) unnamed += games;
    else
      named.push({
        key: String(platform.id),
        label: platformLabel(platform),
        spoken: platform.name,
        value: games,
        shown: formatCount(games),
      });
  }
  return unnamed === 0
    ? named
    : [
        ...named,
        {
          key: 'none',
          label: NO_PLATFORM,
          value: unnamed,
          shown: formatCount(unnamed),
          other: true,
        },
      ];
};

const StatsPage = ({ stats }: { stats: LibraryStats }) => {
  const { colors } = useTheme();
  const { summary, mostPlayed, genres, finished, backlog, rating, steam } = stats;
  const hasPlaytime = genres.top.some((genre) => genre.minutes > 0);
  const oldest = backlog.oldest;

  return (
    <>
      <Totals
        figures={[
          { label: 'HOURS', shown: formatHoursFigure(summary.minutes) },
          { label: 'GAMES', shown: formatCount(summary.games) },
          { label: 'COMPLETED', shown: formatPercent(summary.completionRate) },
        ]}
      />
      <Highlights
        cards={[
          ...(genres.favourite === null
            ? []
            : [{ label: 'FAVOURITE GENRE', title: genres.favourite.name }]),
          ...(mostPlayed === null
            ? []
            : [
                {
                  label: 'MOST PLAYED',
                  title: mostPlayed.name,
                  detail: formatDuration(mostPlayed.minutes),
                  onPress: () => openGame(mostPlayed.gameId),
                },
              ]),
        ]}
      />
      {hasPlaytime ? (
        <StatsSection title="HOURS PER GENRE">
          <Bars bars={genreBars(stats)} />
        </StatsSection>
      ) : null}
      {finished.length === 0 ? null : (
        <StatsSection title="FINISHED PER YEAR">
          <Bars
            bars={finished.map(({ year, games }) => ({
              key: String(year),
              label: String(year),
              value: games,
              shown: formatCount(games),
            }))}
          />
        </StatsSection>
      )}
      {oldest === null ? null : (
        <StatsSection title="BACKLOG">
          <Text style={[type.headline, { color: colors.text }]}>
            {backlog.games === 1 ? '1 game' : `${formatCount(backlog.games)} games`}
          </Text>
          <Text style={[type.subhead, { color: colors.muted }]}>
            {[`Oldest: ${oldest.name}`, waitingFor(oldest.waitingSince, Date.now())]
              .filter((part) => part !== null)
              .join(' · ')}
          </Text>
        </StatsSection>
      )}
      <StatsSection title="PLATFORMS">
        <Bars bars={platformBars(stats)} />
      </StatsSection>
      {rating.rated === 0 ? null : (
        <StatsSection title="AVERAGE RATING">
          <StatLine
            icon="star"
            headline={formatStars(rating.averageStars)}
            detail={
              rating.rated === 1
                ? 'from 1 rated game'
                : `from ${formatCount(rating.rated)} rated games`
            }
          />
        </StatsSection>
      )}
      {steam.onSteam === 0 ? null : (
        <StatsSection title="STEAM">
          <StatLine
            headline={`${formatCount(steam.onSteam)} on Steam`}
            detail={`· ${formatCount(steam.addedByYou)} added by you`}
          />
        </StatsSection>
      )}
    </>
  );
};

const StatsScreen = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const state = useQuery(
    async (adapter) => {
      const stop = startTimer('stats');
      const stats = await readStats(adapter, IMPORT_NODE_ID);
      stop();
      return stats;
    },
    LIBRARY_STATS_TABLES,
    [],
  );

  let content: ReactNode;
  if (state.status === 'loading') content = <StatsSkeleton />;
  else if (state.status === 'failed')
    content = <LoadFailed message="Your stats didn’t load." onRetry={state.retry} />;
  else if (state.data.summary.games === 0)
    content = (
      <View style={styles.empty}>
        <EmptyState icon="stats-chart-outline" message="Add games to see your stats." />
        <PillButton
          label="Find a game"
          icon="search"
          variant="filled"
          onPress={() => router.navigate('/search')}
        />
      </View>
    );
  else content = <StatsPage stats={state.data} />;

  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingBottom: space.xl + insets.bottom }]}>
      <Text
        maxFontSizeMultiplier={displayMaxScale}
        style={[type.display, { color: colors.text }]}
        accessibilityRole="header"
      >
        Gaming Stats
      </Text>
      {content}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg },
  empty: { alignItems: 'center', gap: space.lg },
});

export default StatsScreen;
