import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Frosted } from '@/ui/components/frosted';
import { PrimaryButton } from '@/ui/components/primary-button';
import { displayMaxScale, radius, space, type } from '@/ui/theme';
import { useTheme } from '@/ui/use-theme';

type Props = {
  visible: boolean;
  busy: boolean;
  onLogIn: () => void;
  onClose: () => void;
};

export const SteamDrawer = ({ visible, busy, onLogIn, onClose }: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={busy ? () => undefined : onClose}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      <View
        style={[
          styles.drawer,
          {
            bottom: Math.max(insets.bottom, space.sm),
            boxShadow: `0 -8px 32px ${colors.panelShadow}`,
          },
        ]}
      >
        <Frosted style={[StyleSheet.absoluteFill, styles.backdrop, { borderColor: colors.line }]} />
        <Text
          maxFontSizeMultiplier={displayMaxScale}
          style={[type.displaySmall, { color: colors.text }]}
          accessibilityRole="header"
        >
          Log in with Steam
        </Text>
        <Text style={[type.callout, styles.lead, { color: colors.muted }]}>
          Sync your library with Steam
        </Text>
        <PrimaryButton label="Continue to Steam" busy={busy} onPress={onLogIn} />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  drawer: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    padding: space.lg,
    gap: space.sm,
    borderRadius: radius.sheet,
  },
  backdrop: { borderRadius: radius.sheet, borderWidth: StyleSheet.hairlineWidth },
  lead: { marginBottom: space.sm },
});
