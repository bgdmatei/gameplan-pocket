import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { disabledOpacity, minTouchTarget, radius, space, type } from '../theme';
import { useTheme } from '../use-theme';
import { Frosted } from './frosted';
import { PressableScale } from './pressable-scale';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Variant = 'filled' | 'frosted';

/**
 * `filled`: the gold fill, for the one main action. `frosted`: translucent, for
 * secondary actions laid over art or the ground, like the references' share row.
 * `plain`: raised with a line border, text only, for a card's row of actions.
 */
type PillProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
} & ({ variant?: Variant; icon?: IconName } | { variant: 'plain'; icon?: never });

/** A full-height pill with a label, and an icon before it if given. */
export const PillButton = ({
  label,
  onPress,
  icon,
  variant = 'frosted',
  disabled = false,
}: PillProps) => {
  const { colors } = useTheme();
  if (variant === 'plain') {
    return (
      <PressableScale
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        style={[
          styles.plain,
          { backgroundColor: colors.raised, borderColor: colors.line },
          { opacity: disabled ? disabledOpacity : 1 },
        ]}
      >
        <Text style={[type.callout, styles.plainLabel, { color: colors.text }]} numberOfLines={1}>
          {label}
        </Text>
      </PressableScale>
    );
  }
  const filled = variant === 'filled';
  const ink = filled ? colors.onAccent : colors.text;
  const content = (
    <>
      {icon === undefined ? null : <Ionicons name={icon} size={18} color={ink} />}
      <Text style={[type.headline, { color: ink }]}>{label}</Text>
    </>
  );

  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[styles.pill, { opacity: disabled ? disabledOpacity : 1 }]}
    >
      {filled ? (
        // Solid gold: blur would cost frames for nothing, and its Reduce
        // Transparency fallback would paint over the gold.
        <View style={[styles.fill, { backgroundColor: colors.accentFill }]}>{content}</View>
      ) : (
        <Frosted style={[styles.fill, { borderColor: colors.line }, styles.edge]}>
          {content}
        </Frosted>
      )}
    </PressableScale>
  );
};

/**
 * An Ionicons name, or a glyph drawn by the caller (the sync icon: another icon
 * set, animated). A glyph brings its own colour, so it suits `frosted` only.
 */
type RoundIcon = { icon: IconName; glyph?: never } | { icon?: never; glyph: ReactNode };

type RoundProps = RoundIcon & {
  /** Spoken, since the icon alone says nothing to VoiceOver. */
  label: string;
  onPress: () => void;
  variant?: Variant;
  /** A small dot on the corner: something here needs the player (Account, signed out). */
  badge?: boolean;
};

/** A round icon button: 44 pt, frosted by default. */
export const RoundButton = ({
  icon,
  glyph,
  label,
  onPress,
  variant = 'frosted',
  badge = false,
}: RoundProps) => {
  const { colors } = useTheme();
  const filled = variant === 'filled';
  const drawn = (color: string) =>
    icon === undefined ? glyph : <Ionicons name={icon} size={20} color={color} />;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.round}
    >
      {filled ? (
        <View style={[styles.roundFill, { backgroundColor: colors.accentFill }]}>
          {drawn(colors.onAccent)}
        </View>
      ) : (
        <Frosted style={[styles.roundFill, styles.edge, { borderColor: colors.line }]}>
          {drawn(colors.text)}
        </Frosted>
      )}
      {badge ? <View style={[styles.badge, { backgroundColor: colors.warning }]} /> : null}
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  pill: { minHeight: minTouchTarget + 4, borderRadius: radius.pill },
  fill: {
    flexGrow: 1,
    minHeight: minTouchTarget + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
  },
  edge: { borderWidth: StyleSheet.hairlineWidth },
  plain: {
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  plainLabel: { fontWeight: '600' },
  round: { width: minTouchTarget, height: minTouchTarget, borderRadius: radius.pill },
  roundFill: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  // Outside the frosted fill, which clips to its circle.
  badge: { position: 'absolute', top: 2, right: 2, width: 10, height: 10, borderRadius: 5 },
});
