import { NOTE_ITEM_TYPES, NOTE_LOCATION_MAX_LENGTH, NOTE_TEXT_MAX_LENGTH } from '@gameplan/domain';
import type { NoteItemType } from '@gameplan/domain';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Chip } from '@/ui/components/chip';
import { SkeletonBlock } from '@/ui/components/skeleton';
import { NOTE_TYPE_LABEL } from '@/ui/labels';
import { minTouchTarget, radius, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

export type NoteDraft = { type: NoteItemType; text: string; location: string };

type Props = {
  draft: NoteDraft;
  onChange: (draft: NoteDraft) => void;
  autoFocus?: boolean;
};

/** Type, text and location: the fields shared by adding a note and editing one. */
export const NoteForm = ({ draft, onChange, autoFocus = false }: Props) => {
  const { colors } = useTheme();
  const input = [
    styles.input,
    { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface },
  ];

  return (
    <View style={styles.form}>
      <View style={styles.wrap} accessibilityLabel="Note type">
        {NOTE_ITEM_TYPES.map((noteType) => (
          <Chip
            key={noteType}
            label={NOTE_TYPE_LABEL[noteType]}
            selected={draft.type === noteType}
            onPress={() => onChange({ ...draft, type: noteType })}
          />
        ))}
      </View>

      <View style={styles.field}>
        <Text style={[type.label, { color: colors.muted }]}>NOTE</Text>
        <TextInput
          value={draft.text}
          onChangeText={(text) => onChange({ ...draft, text })}
          placeholder="What do you want to remember?"
          placeholderTextColor={colors.muted}
          multiline
          // While scrollable, iOS let a drag that started on the field focus it
          // at its end. Disabled, the page takes the drag and only a tap edits.
          // The field grows with its text, so it never needs to scroll.
          scrollEnabled={false}
          autoFocus={autoFocus}
          maxLength={NOTE_TEXT_MAX_LENGTH}
          accessibilityLabel="Note"
          style={[type.body, ...input, styles.text]}
        />
      </View>

      <View style={styles.field}>
        <Text style={[type.label, { color: colors.muted }]}>WHERE (OPTIONAL)</Text>
        <TextInput
          value={draft.location}
          onChangeText={(location) => onChange({ ...draft, location })}
          placeholder="Chapter 3, the old mill"
          placeholderTextColor={colors.muted}
          maxLength={NOTE_LOCATION_MAX_LENGTH}
          returnKeyType="done"
          accessibilityLabel="Where"
          style={[type.body, ...input, styles.pill]}
        />
      </View>
    </View>
  );
};

const CHIP_WIDTHS = [72, 72, 88, 64];

export const NoteFormSkeleton = () => (
  <View style={styles.form}>
    <View style={styles.wrap}>
      {CHIP_WIDTHS.map((width, index) => (
        <SkeletonBlock key={index} width={width} height={minTouchTarget - 12} round={radius.pill} />
      ))}
    </View>
    <View style={styles.field}>
      <SkeletonBlock width={40} height={13} round={radius.pill} />
      <SkeletonBlock width="100%" height={160} round={radius.card} />
    </View>
    <View style={styles.field}>
      <SkeletonBlock width={120} height={13} round={radius.pill} />
      <SkeletonBlock width="100%" height={minTouchTarget + 2} round={radius.pill} />
    </View>
  </View>
);

const styles = StyleSheet.create({
  form: { gap: space.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  field: { gap: space.sm },
  input: {
    minHeight: minTouchTarget,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  // The note is a soft card to write in; the one-line location a pill, like the search field.
  text: { minHeight: 160, textAlignVertical: 'top', borderRadius: radius.card },
  pill: { borderRadius: radius.pill },
});
