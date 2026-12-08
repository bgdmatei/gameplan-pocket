import {
  DomainValidationError,
  ENTRY_STATUSES,
  TRANSITIONS,
  hoursMinutesToMinutes,
  minutesToHoursMinutes,
} from '@gameplan/domain';
import type { EntryPatch, LibraryEntry, Platform } from '@gameplan/domain';
import { LIBRARY_ENTRY_TABLES, isUnsortedImport } from '@gameplan/storage';
import { IMPORT_NODE_ID } from '@gameplan/sync';
import { Stack, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useDatabase } from '@/data/database';
import { syncEnv, today } from '@/data/env';
import { startTimer } from '@/data/perf';
import { useQuery } from '@/data/use-query';
import { Chip } from '@/ui/components/chip';
import { orderPlatforms, platformLabel } from '@/ui/platforms';
import { RoundButton } from '@/ui/components/pill-button';
import { StarRating } from '@/ui/components/star-rating';
import { StatusChips } from '@/ui/components/status-chips';
import { useToast } from '@/ui/components/toast';
import { minTouchTarget, radius, space, tabularNumbers, type } from '@/ui/theme';
import type { Colors } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';
import { editEntry } from './edit-entry';

type Props = {
  entry: LibraryEntry;
  /** Only the game's own platforms are offered. */
  platforms: readonly Platform[];
};

/**
 * Edits an entry one field at a time: each control saves its own change as
 * one op. A control shows the new value at once from `pending`, and the next
 * entry from `useQuery` replaces it; a refused change drops it again and the
 * toast says why.
 */
export const EntryEditor = ({ entry, platforms }: Props) => {
  const { colors } = useTheme();
  const adapter = useDatabase();
  const toast = useToast();
  const navigation = useNavigation();
  const [pending, setPending] = useState<EntryPatch>({});

  // Times a change until the database's own copy of it is on screen (T19).
  const writeTimer = useRef<(() => void) | null>(null);
  useEffect(() => {
    setPending({});
    writeTimer.current?.();
    writeTimer.current = null;
  }, [entry]);

  // The header outlives this editor: once the game is archived (or the editor
  // otherwise goes), take its buttons with it until it's restored. Both forms:
  // iOS 26 reads the items, so clearing headerRight alone left a stale star (#32).
  useEffect(
    () => () =>
      navigation.setOptions({ headerRight: undefined, unstable_headerRightItems: undefined }),
    [navigation],
  );

  const unsortedQuery = useQuery(
    (db) => isUnsortedImport(db, entry.id, IMPORT_NODE_ID),
    LIBRARY_ENTRY_TABLES,
    [entry.id],
  );
  const [sortedHere, setSortedHere] = useState(false);
  const unsorted =
    unsortedQuery.status === 'ready' &&
    unsortedQuery.data &&
    !sortedHere &&
    pending.status === undefined;
  const shown = { ...entry, ...pending };
  const statuses = ENTRY_STATUSES.filter(
    (status) =>
      status === shown.status ||
      ((unsorted || TRANSITIONS[shown.status].includes(status)) &&
        !(status === 'wishlist' && entry.ownedOnSteam === true)),
  );

  /** Resolves `false` when the change was refused or failed, after saying so. */
  const save = async (patch: EntryPatch, claimStatus = false): Promise<boolean> => {
    setPending((current) => ({ ...current, ...patch }));
    writeTimer.current = startTimer('write');
    try {
      await editEntry(adapter, syncEnv, {
        entryId: entry.id,
        patch,
        today: today(),
        gamePlatformIds: platforms.map((platform) => platform.id),
        claimStatus,
      });
      if (claimStatus) setSortedHere(true);
      return true;
    } catch (error) {
      setPending((current) => {
        const next = { ...current };
        for (const field of Object.keys(patch)) delete next[field as keyof EntryPatch];
        return next;
      });
      if (error instanceof DomainValidationError) toast.showRejected(error);
      else toast.show('The change couldn’t be saved. Try again.');
      return false;
    }
  };

  const archive = async () => {
    if (await save({ archived: true }))
      toast.show('Archived. It’s in the Archive, with its rating and notes.');
  };

  // A filled star while favourited, an outline when not (#32).
  const favouriteButton = (
    <RoundButton
      glyph={
        <Ionicons
          name={shown.favourite ? 'star' : 'star-outline'}
          size={20}
          color={shown.favourite ? colors.favourite : colors.text}
        />
      }
      label={shown.favourite ? 'Remove from favourites' : 'Favourite'}
      onPress={() => void save({ favourite: !shown.favourite })}
    />
  );
  const archiveButton = (
    <RoundButton icon="archive-outline" label="Archive this game" onPress={() => void archive()} />
  );

  return (
    <View style={styles.editor}>
      {/*
       * Favouriting and archiving act on the whole game, so they sit in the
       * header, not mid-page (#32). Frosted round buttons like Library's: gold
       * sank into the cover behind the header. On iOS 26 each is its own item
       * with the bar's glass pill hidden, so pill and button don't stack
       * (headerRightItems is how to ask for that).
       */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerButtons}>
              {favouriteButton}
              {archiveButton}
            </View>
          ),
          unstable_headerRightItems: () => [
            { type: 'custom', element: favouriteButton, hidesSharedBackground: true },
            { type: 'custom', element: archiveButton, hidesSharedBackground: true },
          ],
        }}
      />
      <Section label="STATUS">
        <StatusChips
          options={ENTRY_STATUSES}
          allowed={statuses}
          selected={unsorted ? null : shown.status}
          onSelect={(status) => void save({ status }, unsorted)}
        />
      </Section>

      <Section label="RATING">
        <StarRating rating={shown.rating} onChange={(rating) => void save({ rating })} />
      </Section>

      {platforms.length === 0 ? null : (
        <Section label="PLATFORM">
          <View style={styles.wrap}>
            {orderPlatforms(platforms).map((platform) => (
              <Chip
                key={platform.id}
                label={platformLabel(platform)}
                accessibilityLabel={platform.name}
                selected={shown.platformId === platform.id}
                // Switches platform; a game in the library always keeps one.
                onPress={() => void save({ platformId: platform.id })}
              />
            ))}
          </View>
        </Section>
      )}

      <Section label="PLAYTIME">
        <Playtime
          minutes={shown.playtimeMinutes}
          onSave={(hoursMinutes) => {
            try {
              void save({ playtimeMinutes: hoursMinutesToMinutes(hoursMinutes) });
            } catch (error) {
              toast.showRejected(error);
            }
          }}
        />
      </Section>
    </View>
  );
};

const cardColours = (colors: Colors) => ({
  backgroundColor: colors.surface,
  borderColor: colors.line,
});

const Section = ({ label, children }: { label: string; children: ReactNode }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, styles.card, cardColours(colors)]}>
      <Text style={[type.label, { color: colors.muted }]}>{label}</Text>
      {children}
    </View>
  );
};

type FieldProps = {
  label: string;
  /** The saved value. Callers key the field by it, so it starts again when it changes. */
  value: string;
  onSave: (text: string) => void;
  numeric?: boolean;
};

/**
 * A text field that saves when editing ends (blur or return), not on every
 * keystroke, so typing "45" is one op, not two.
 */
const Field = ({ label, value, onSave, numeric = false }: FieldProps) => {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(value);

  return (
    <View style={styles.field}>
      <Text style={[type.caption, { color: colors.muted }]}>{label}</Text>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onEndEditing={() => {
          if (draft.trim() === '') setDraft(value);
          else if (draft !== value) onSave(draft);
        }}
        keyboardType={numeric ? 'number-pad' : 'default'}
        returnKeyType="done"
        accessibilityLabel={label}
        style={[
          type.body,
          numeric && tabularNumbers,
          styles.input,
          { color: colors.text, borderColor: colors.line, backgroundColor: colors.raised },
        ]}
      />
    </View>
  );
};

const Playtime = ({
  minutes,
  onSave,
}: {
  minutes: number;
  onSave: (value: { hours: number; minutes: number }) => void;
}) => {
  const current = minutesToHoursMinutes(minutes);
  const hours = String(current.hours);
  const mins = String(current.minutes);

  return (
    <View style={styles.fields} key={minutes}>
      <Field
        label="Hours"
        value={hours}
        numeric
        onSave={(text) => onSave({ hours: Number(text), minutes: current.minutes })}
      />
      <Field
        label="Minutes"
        value={mins}
        numeric
        onSave={(text) => onSave({ hours: current.hours, minutes: Number(text) })}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  editor: { gap: space.md },
  section: { gap: space.sm },
  /** Each section is a soft card on the ground, like the references' panels. */
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: space.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  fields: { flexDirection: 'row', gap: space.md },
  field: { width: 128, gap: space.xs },
  input: {
    minHeight: minTouchTarget,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderRadius: radius.small,
  },
  headerButtons: { flexDirection: 'row', gap: space.sm },
});
