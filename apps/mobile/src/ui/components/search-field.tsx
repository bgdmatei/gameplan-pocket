import Ionicons from '@expo/vector-icons/Ionicons';
import { CATALOG_LIMITS } from '@gameplan/contracts';
import { StyleSheet, TextInput, View } from 'react-native';
import { minTouchTarget, radius, space, type } from '../theme';
import { useTheme } from '../use-theme';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  accessibilityLabel: string;
};

export const SearchField = ({ value, onChangeText, accessibilityLabel }: Props) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="Game name"
        placeholderTextColor={colors.muted}
        accessibilityLabel={accessibilityLabel}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
        maxLength={CATALOG_LIMITS.queryMaxLength}
        style={[styles.input, { color: colors.text }]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: minTouchTarget,
    paddingVertical: 0,
    fontSize: type.body.fontSize,
    fontWeight: type.body.fontWeight,
  },
});
