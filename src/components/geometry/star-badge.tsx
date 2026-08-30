import { Canvas, Path } from '@shopify/react-native-skia';
import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { mix } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';

import { makeStar8Path } from './paths';

type StarBadgeProps = {
  size: number;
  /** Defaults to the emerald primary. */
  fill?: string;
  /**
   * Draw the hairline variant. A clip shape eats a normal border, so the rule is
   * a full-size copy of the star behind a 1 dp inset copy in `fill` (spec §5.3).
   */
  outline?: boolean;
  /** Defaults to 12% gold mixed into base-100. */
  outlineColor?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * The rub el hizb star as a badge — surah numbers, feature icons, the app mark.
 * Children are centred on top of the shape.
 */
export function StarBadge({
  size,
  fill,
  outline = false,
  outlineColor,
  children,
  style,
}: StarBadgeProps) {
  const colors = useColors();
  const fillColor = fill ?? colors.primary;
  const hairline = outlineColor ?? mix(colors.base100, colors.secondary, 0.12);

  const outerPath = useMemo(() => makeStar8Path(size), [size]);
  const innerPath = useMemo(() => makeStar8Path(size, outline ? 1 : 0), [size, outline]);

  return (
    <View style={[{ width: size, height: size }, styles.container, style]}>
      <Canvas style={StyleSheet.absoluteFill}>
        {outline ? <Path path={outerPath} color={hairline} /> : null}
        <Path path={innerPath} color={fillColor} />
      </Canvas>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
