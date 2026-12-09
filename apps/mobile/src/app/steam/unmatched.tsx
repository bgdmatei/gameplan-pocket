import Ionicons from '@expo/vector-icons/Ionicons';
import type { UnmatchedGame } from '@gameplan/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { Pressable } from 'react-native-gesture-handler';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { steamApi } from '@/features/steam/steam-client';
import { EmptyState } from '@/ui/components/empty-state';
import { LoadFailed } from '@/ui/components/load-failed';
import { PlainRowsSkeleton } from '@/ui/components/skeleton';
import { useToast } from '@/ui/components/toast';
import { SESSION_ENDED, STEAM_NOT_ANSWERED } from '@/ui/labels';
import { displayMaxScale, minTouchTarget, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

type State =
  | { status: 'loading' }
  | { status: 'ready'; games: readonly UnmatchedGame[] }
  | { status: 'failed' };

const HIDE_WIDTH = 80;

type RowProps = { game: UnmatchedGame; onHide: (game: UnmatchedGame) => void };

const UnmatchedRow = ({ game, onHide }: RowProps) => {
  const { colors } = useTheme();
  const open = () =>
    router.push({
      pathname: '/steam/match',
      params: { appId: String(game.appId), name: game.name },
    });
  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={HIDE_WIDTH / 2}
      overshootRight={false}
      renderRightActions={(_progress, _translation, swipeable) => (
        <Pressable
          onPress={() => {
            swipeable.close();
            onHide(game);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Hide ${game.name}`}
          style={[styles.hide, { backgroundColor: colors.destructiveFill }]}
        >
          <Ionicons name="eye-off-outline" size={24} color={colors.onDestructive} />
        </Pressable>
      )}
    >
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Match ${game.name}`}
        accessibilityActions={[{ name: 'hide', label: 'Hide' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'hide') onHide(game);
        }}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: pressed ? colors.raised : colors.background,
            borderBottomColor: colors.line,
          },
        ]}
      >
        <Text style={[type.body, styles.name, { color: colors.text }]}>{game.name}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </ReanimatedSwipeable>
  );
};

const UnmatchedScreen = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [state, setState] = useState<State>({ status: 'loading' });
  const latestLoad = useRef(0);
  const hiddenHere = useRef(new Set<number>());

  const load = useCallback(async () => {
    latestLoad.current += 1;
    const started = latestLoad.current;
    const listed = await steamApi.unmatched();
    if (started !== latestLoad.current) return;
    setState(
      listed.kind === 'ok'
        ? {
            status: 'ready',
            games: listed.value.filter((game) => !hiddenHere.current.has(game.appId)),
          }
        : { status: 'failed' },
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const hide = (game: UnmatchedGame) => {
    Alert.alert(`Hide ${game.name}?`, 'It won’t be listed or imported again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Hide',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            const hidden = await steamApi.choose(game.appId, { ignore: true });
            if (hidden.kind === 'ok' || hidden.kind === 'not_found') {
              hiddenHere.current.add(game.appId);
              setState((current) =>
                current.status === 'ready'
                  ? {
                      status: 'ready',
                      games: current.games.filter((other) => other.appId !== game.appId),
                    }
                  : current,
              );
              return;
            }
            toast.show(
              hidden.kind === 'signed_out' ? SESSION_ENDED : STEAM_NOT_ANSWERED,
              'problem',
            );
          })();
        },
      },
    ]);
  };

  return (
    <FlatList
      data={state.status === 'ready' ? state.games : []}
      keyExtractor={(game) => String(game.appId)}
      renderItem={({ item }) => <UnmatchedRow game={item} onHide={hide} />}
      contentContainerStyle={[styles.page, { paddingBottom: space.xl + insets.bottom }]}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text
            maxFontSizeMultiplier={displayMaxScale}
            style={[type.display, { color: colors.text }]}
            accessibilityRole="header"
          >
            Games to match
          </Text>
          <Text style={[type.callout, { color: colors.muted }]}>
            (Swipe left on a game to hide it.)
          </Text>
        </View>
      }
      ListEmptyComponent={
        state.status === 'failed' ? (
          <LoadFailed
            message="Your Steam games couldn’t be loaded."
            onRetry={() => {
              setState({ status: 'loading' });
              void load();
            }}
          />
        ) : state.status === 'loading' ? (
          <PlainRowsSkeleton label="Loading your Steam games" />
        ) : (
          <EmptyState icon="checkmark-circle-outline" message="Every Steam game is matched." />
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  page: { padding: space.lg },
  header: { gap: space.xs, marginBottom: space.md },
  row: {
    minHeight: minTouchTarget + space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { flex: 1 },
  hide: { width: HIDE_WIDTH, alignItems: 'center', justifyContent: 'center' },
});

export default UnmatchedScreen;
