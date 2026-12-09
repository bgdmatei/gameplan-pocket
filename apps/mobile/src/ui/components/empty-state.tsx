import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { space, type } from '../theme';
import { useTheme } from '../use-theme';

type Props = {
  /** A glyph above the message. */
  icon: ComponentProps<typeof Ionicons>['name'];
  message: string;
};

/** What a list says when it has nothing to show: centred, muted, with an icon. */
export const EmptyState = ({ icon, message }: Props) => {
  const { colors } = useTheme();

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={32} color={colors.muted} />
      <Text style={[type.body, styles.message, { color: colors.muted }]}>{message}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: space.md, paddingHorizontal: space.xl, paddingTop: space.xxl },
  message: { textAlign: 'center' },
});
