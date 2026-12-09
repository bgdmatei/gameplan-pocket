import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/ui/components/pressable-scale';
import { minTouchTarget, radius, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

export const StatsRow = () => {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[type.label, { color: colors.muted }]} accessibilityRole="header">
        STATS
      </Text>
      <PressableScale
        onPress={() => router.push('/stats')}
        accessibilityRole="button"
        accessibilityLabel="Stats"
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}
      >
        <Text style={[type.headline, styles.label, { color: colors.text }]}>Stats</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.muted} />
      </PressableScale>
    </View>
  );
};

const styles = StyleSheet.create({
  section: { gap: space.sm },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTouchTarget,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: { flex: 1 },
});
