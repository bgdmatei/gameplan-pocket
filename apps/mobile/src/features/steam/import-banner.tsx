import type { Import, ImportFailure } from '@gameplan/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { space, tabularNumbers, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';
import { isRunning, pollImports } from './import-poller';
import { steamApi } from './steam-client';

const FAILURE: Record<ImportFailure, string> = {
  private_profile:
    'Your Steam game details are private. In Steam, open your profile → Edit Profile → Privacy Settings, set Game details to Public, then tap Sync under Account.',
  not_linked: 'Steam refused this account. Connect it again under Account.',
  invalid_steam_id: 'Steam refused this account. Connect it again under Account.',
  unavailable:
    'Steam didn’t answer. The import will try again tomorrow, or tap Sync under Account.',
};

const useLatestImport = (): Import | null => {
  const [latest, setLatest] = useState<Import | null>(null);

  useFocusEffect(
    useCallback(() => {
      let stop: (() => void) | null = null;
      const begin = () => {
        stop ??= pollImports({ latest: steamApi.latest, onImport: setLatest });
      };
      const end = () => {
        stop?.();
        stop = null;
        setLatest(null);
      };
      if (AppState.currentState === 'active') begin();
      const app = AppState.addEventListener('change', (next) => {
        if (next === 'active') begin();
        else if (next === 'background') end();
      });
      return () => {
        app.remove();
        end();
      };
    }, []),
  );

  return latest;
};

export const ImportBanner = () => {
  const { colors } = useTheme();
  const latest = useLatestImport();

  if (latest === null) return null;

  if (isRunning(latest)) {
    const progress =
      latest.total > 0
        ? `Importing ${latest.done.toLocaleString()}/${latest.total.toLocaleString()}`
        : 'Importing';
    return (
      <View style={styles.banner} accessibilityRole="progressbar" accessibilityLabel={progress}>
        <ActivityIndicator color={colors.muted} />
        <Text style={[type.subhead, tabularNumbers, { color: colors.muted }]}>{progress}</Text>
      </View>
    );
  }

  if (latest.state === 'failed' && latest.reason !== null) {
    return (
      <View style={styles.banner}>
        <Text style={[type.subhead, styles.reason, { color: colors.muted }]}>
          {FAILURE[latest.reason]}
        </Text>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  reason: { flex: 1, textAlign: 'center' },
});
