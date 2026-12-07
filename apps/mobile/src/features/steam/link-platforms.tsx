import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { openAuthSessionAsync } from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useDatabase } from '@/data/database';
import { PressableScale } from '@/ui/components/pressable-scale';
import { useToast } from '@/ui/components/toast';
import { disabledOpacity, minTouchTarget, radius, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';
import { linkSteam } from './link-steam';
import type { AuthSessionResult, LinkOutcome } from './link-steam';
import { steamApi } from './steam-client';
import { rememberSteamLink } from './steam-link-state';
import { SteamDrawer } from './steam-drawer';

type Known = { linked: false } | { linked: true; toMatch: number };

const LINK_FAILED = 'Linking Steam didn’t work. Try again.';
const NOT_ANSWERED = 'Steam didn’t answer. Try again.';
const SESSION_ENDED = 'Your sign-in ended. Sign in again to keep this library.';

const openAuthSession = async (url: string, returnUrl: string): Promise<AuthSessionResult> => {
  const result = await openAuthSessionAsync(url, returnUrl);
  return result.type === 'success' ? { type: 'success', url: result.url } : { type: 'cancel' };
};

const load = async (): Promise<Known | null> => {
  const status = await steamApi.status();
  if (status.kind !== 'ok') return null;
  if (!status.value.linked) return { linked: false };
  const unmatched = await steamApi.unmatched();
  return { linked: true, toMatch: unmatched.kind === 'ok' ? unmatched.value.length : 0 };
};

type PillProps = { label: string; disabled: boolean; onPress: () => void };

const Pill = ({ label, disabled, onPress }: PillProps) => {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[
        styles.pill,
        { backgroundColor: colors.raised, borderColor: colors.line },
        { opacity: disabled ? disabledOpacity : 1 },
      ]}
    >
      <Text style={[type.callout, styles.pillLabel, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
};

export const LinkPlatforms = () => {
  const { colors } = useTheme();
  const toast = useToast();
  const adapter = useDatabase();
  const [known, setKnown] = useState<Known | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const loaded = await load();
    if (loaded !== null) setKnown(loaded);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const linked = known?.linked;
  useEffect(() => {
    if (linked === undefined) return;
    rememberSteamLink(adapter, linked).catch(() => undefined);
  }, [adapter, linked]);

  const logIn = async (): Promise<void> => {
    setLinking(true);
    const outcome = await linkSteam({ api: steamApi, openAuthSession }).catch(
      (): LinkOutcome => 'failed',
    );
    setLinking(false);
    if (outcome === 'cancelled') return;
    setDrawer(false);
    switch (outcome) {
      case 'linked':
        toast.show('Steam connected. Importing your library.', 'success');
        setKnown({ linked: true, toMatch: 0 });
        await refresh();
        return;
      case 'signed_out':
        toast.show(SESSION_ENDED);
        return;
      case 'already_linked':
        toast.show('That Steam account is linked to another Gameplan account.', 'problem');
        return;
      default:
        toast.show(LINK_FAILED, 'problem');
    }
  };

  const sync = async (): Promise<void> => {
    setBusy(true);
    const started = await steamApi.startImport();
    setBusy(false);
    if (started.kind === 'ok') {
      toast.show('Importing your Steam library.');
      return;
    }
    if (started.kind === 'not_linked') {
      setKnown({ linked: false });
      return;
    }
    toast.show(started.kind === 'signed_out' ? SESSION_ENDED : NOT_ANSWERED, 'problem');
  };

  const disconnect = (): void => {
    Alert.alert('Disconnect Steam?', 'Your games stay in your library.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy(true);
            const unlinked = await steamApi.unlink();
            setBusy(false);
            if (unlinked.kind === 'ok') {
              setKnown({ linked: false });
              return;
            }
            toast.show(unlinked.kind === 'signed_out' ? SESSION_ENDED : NOT_ANSWERED, 'problem');
          })();
        },
      },
    ]);
  };

  if (known === null) return null;

  const toMatch = known.linked ? known.toMatch : 0;

  return (
    <View style={styles.section}>
      <Text style={[type.label, { color: colors.muted }]} accessibilityRole="header">
        LINK PLATFORMS
      </Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={styles.row}>
          <Ionicons name="logo-steam" size={22} color={colors.text} />
          <Text style={[type.headline, styles.name, { color: colors.text }]}>Steam</Text>
          {known.linked ? null : (
            <Pill label="Connect" disabled={busy} onPress={() => setDrawer(true)} />
          )}
        </View>
        {toMatch > 0 ? (
          <PressableScale
            onPress={() => router.push('/steam/unmatched')}
            accessibilityRole="button"
            style={styles.toMatch}
          >
            <Text style={[type.callout, styles.name, { color: colors.muted }]}>
              {toMatch === 1 ? '1 game to match' : `${String(toMatch)} games to match`}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </PressableScale>
        ) : null}
        {known.linked ? (
          <View style={styles.actions}>
            <View style={styles.action}>
              <Pill label="Sync" disabled={busy} onPress={() => void sync()} />
            </View>
            <View style={styles.action}>
              <Pill label="Disconnect" disabled={busy} onPress={disconnect} />
            </View>
          </View>
        ) : null}
      </View>
      <SteamDrawer
        visible={drawer}
        busy={linking}
        onLogIn={() => void logIn()}
        onClose={() => setDrawer(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  section: { gap: space.sm },
  card: {
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flex: 1 },
  toMatch: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchTarget },
  actions: { flexDirection: 'row', gap: space.sm },
  action: { flex: 1 },
  pill: {
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillLabel: { fontWeight: '600' },
});
