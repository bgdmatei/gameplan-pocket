import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { DimensionValue } from 'react-native';
import { PressableScale } from '@/ui/components/pressable-scale';
import { SkeletonBlock } from '@/ui/components/skeleton';
import { radius, space, tabularNumbers, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';
import { barShare } from './format';

export type Bar = {
  key: string;
  label: string;
  spoken?: string;
  value: number;
  shown: string;
  other?: boolean;
};

const useCard = () => {
  const { colors } = useTheme();
  return [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }];
};

export const StatsSection = ({ title, children }: { title: string; children: ReactNode }) => {
  const { colors } = useTheme();
  const card = useCard();
  return (
    <View style={styles.section}>
      <Text style={[type.label, { color: colors.muted }]} accessibilityRole="header">
        {title}
      </Text>
      <View style={card}>{children}</View>
    </View>
  );
};

export const Totals = ({ figures }: { figures: { label: string; shown: string }[] }) => {
  const { colors } = useTheme();
  const card = useCard();
  return (
    <View style={[card, styles.totals]}>
      {figures.map(({ label, shown }) => (
        <View
          key={label}
          style={styles.total}
          accessible
          accessibilityLabel={`${label.toLowerCase()}: ${shown}`}
        >
          <Text style={[type.title, tabularNumbers, { color: colors.text }]}>{shown}</Text>
          <Text style={[type.label, { color: colors.muted }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
};

type Highlight = { label: string; title: string; detail?: string; onPress?: () => void };

const HighlightCard = ({ label, title, detail, onPress }: Highlight) => {
  const { colors } = useTheme();
  const card = useCard();
  const body = (
    <>
      <View style={styles.highlightHead}>
        <Text style={[type.label, styles.grow, { color: colors.muted }]}>{label}</Text>
        {onPress === undefined ? null : (
          <Ionicons name="chevron-forward" size={14} color={colors.muted} />
        )}
      </View>
      <Text style={[type.headline, { color: colors.text }]} numberOfLines={2}>
        {title}
      </Text>
      {detail === undefined ? null : (
        <Text style={[type.subhead, tabularNumbers, { color: colors.muted }]}>{detail}</Text>
      )}
    </>
  );
  if (onPress === undefined) return <View style={[card, styles.grow]}>{body}</View>;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label.toLowerCase()}: ${title}${detail === undefined ? '' : `, ${detail}`}`}
      style={[card, styles.grow]}
    >
      {body}
    </PressableScale>
  );
};

export const Highlights = ({ cards }: { cards: Highlight[] }) =>
  cards.length === 0 ? null : (
    <View style={styles.pair}>
      {cards.map((highlight) => (
        <HighlightCard key={highlight.label} {...highlight} />
      ))}
    </View>
  );

export const Bars = ({ bars }: { bars: Bar[] }) => {
  const { colors } = useTheme();
  const largest = Math.max(
    0,
    ...bars
      .filter((bar) => bar.other !== true && Number.isFinite(bar.value))
      .map((bar) => bar.value),
  );
  return (
    <View style={styles.bars}>
      {bars.map((bar) => (
        <View
          key={bar.key}
          style={styles.bar}
          accessible
          accessibilityLabel={`${bar.spoken ?? bar.label}: ${bar.shown}`}
        >
          <View style={styles.barHead}>
            <Text
              style={[
                type.callout,
                styles.grow,
                { color: bar.other === true ? colors.muted : colors.text },
              ]}
              numberOfLines={1}
            >
              {bar.label}
            </Text>
            <Text style={[type.callout, tabularNumbers, { color: colors.muted }]}>{bar.shown}</Text>
          </View>
          <View style={[styles.track, { backgroundColor: colors.raised }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${String(barShare(bar.value, largest) * 100)}%` as DimensionValue,
                  backgroundColor: bar.other === true ? colors.muted : colors.accentFill,
                },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
};

export const StatLine = ({
  icon,
  headline,
  detail,
}: {
  icon?: 'star';
  headline: string;
  detail: string;
}) => {
  const { colors } = useTheme();
  return (
    <View style={styles.line} accessible accessibilityLabel={`${headline}, ${detail}`}>
      {icon === undefined ? null : <Ionicons name={icon} size={20} color={colors.accent} />}
      <Text style={[type.headline, tabularNumbers, { color: colors.text }]}>{headline}</Text>
      <Text style={[type.subhead, styles.grow, { color: colors.muted }]}>{detail}</Text>
    </View>
  );
};

export const StatsSkeleton = () => (
  <View
    style={styles.skeleton}
    accessible
    accessibilityLabel="Loading your stats"
    accessibilityState={{ busy: true }}
  >
    <SkeletonBlock width="100%" height={76} round={radius.card} />
    <View style={styles.pair}>
      <View style={styles.grow}>
        <SkeletonBlock width="100%" height={96} round={radius.card} />
      </View>
      <View style={styles.grow}>
        <SkeletonBlock width="100%" height={96} round={radius.card} />
      </View>
    </View>
    <SkeletonBlock width="100%" height={220} round={radius.card} />
    <SkeletonBlock width="100%" height={140} round={radius.card} />
  </View>
);

const styles = StyleSheet.create({
  section: { gap: space.sm },
  card: {
    padding: space.lg,
    gap: space.xs,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  totals: { flexDirection: 'row' },
  total: { flex: 1, alignItems: 'center', gap: space.xs },
  pair: { flexDirection: 'row', gap: space.md },
  grow: { flex: 1 },
  highlightHead: { flexDirection: 'row', alignItems: 'center' },
  bars: { gap: space.md },
  bar: { gap: space.xs },
  barHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  skeleton: { gap: space.lg },
});
