import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';

/**
 * The player's secondary control (spec §6.9's speed, repeat, timer, queue).
 *
 * Shared rather than repeated because the sleep timer's chip has to live in its
 * own component — it counts down once a second, and a chip on the player screen
 * would re-render the whole screen at that rate. Two copies of the same outline
 * is how they drift apart, so there is one.
 *
 * **Active is a border weight, not a fill.** §5 gives the filled pill to the
 * primary action; a row of four filled chips under the transport would compete
 * with play, which is the only thing on the screen that should look pressable
 * at a glance.
 */
export function Chip({
  label,
  text,
  active,
  onPress,
}: {
  label: string;
  text: string;
  active: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: withAlpha(colors.baseContent, active ? 0.8 : 0.25),
          backgroundColor: pressed ? withAlpha(colors.baseContent, 0.08) : 'transparent',
        },
      ]}>
      <Text variant="caption" style={{ color: withAlpha(colors.baseContent, active ? 1 : 0.7) }}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
