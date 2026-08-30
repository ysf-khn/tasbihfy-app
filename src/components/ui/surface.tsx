import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { Lattice, type LatticeFade } from '@/components/geometry/lattice';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing, type LatticeVariant } from '@/theme/tokens';

type PanelTone =
  /** Cards and raised surfaces on the app background. */
  | 'raised'
  /** Dark evergreen hero bands. */
  | 'neutral';

type PanelProps = ViewProps & {
  tone?: PanelTone;
  /** Lattice fade variant, or `false` for a surface with no pattern. */
  lattice?: LatticeFade | false;
  density?: LatticeVariant;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * A surface in the Tasbihfy design language: flat token colour, 16 dp radius,
 * and the rub el hizb lattice behind the content in the surface's own
 * foreground colour — gold on ivory, cream on evergreen.
 */
export function Panel({
  tone = 'raised',
  lattice = 'default',
  density = 'normal',
  padded = true,
  style,
  children,
  ...rest
}: PanelProps) {
  const colors = useColors();
  const background = tone === 'neutral' ? colors.neutral : colors.base200;
  const latticeColor = tone === 'neutral' ? colors.neutralContent : colors.secondary;

  return (
    <View
      {...rest}
      style={[
        styles.panel,
        { backgroundColor: background },
        padded && styles.padded,
        style,
      ]}>
      {lattice === false ? null : (
        <Lattice color={latticeColor} fade={lattice} density={density} />
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  padded: {
    padding: spacing.lg,
  },
});
