import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { ornament, radii, spacing } from '@/theme/tokens';

/**
 * Gold rule on each side of a centred diamond — the section break used
 * throughout the app (spec §5.3).
 */
export function OrnamentDivider({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const rule = { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: withAlpha(colors.secondary, ornament.ruleOpacity) };

  return (
    <View style={[styles.dividerRow, style]}>
      <View style={rule} />
      <View
        style={[
          styles.diamond,
          {
            width: ornament.diamondSize,
            height: ornament.diamondSize,
            marginHorizontal: ornament.diamondGap,
            backgroundColor: colors.secondary,
          },
        ]}
      />
      <View style={rule} />
    </View>
  );
}

/** 40 × 2 gold bar sitting under a section heading. */
export function HeadingRule({
  align = 'left',
  style,
}: {
  align?: 'left' | 'center';
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        {
          width: ornament.headingRule.width,
          height: ornament.headingRule.height,
          marginTop: ornament.headingRule.offset,
          backgroundColor: colors.secondary,
          alignSelf: align === 'center' ? 'center' : 'flex-start',
        },
        style,
      ]}
    />
  );
}

/**
 * The traditional double frame: a 1 dp outer border plus a second hairline inset
 * 5 dp inside it. Use sparingly — hero and share surfaces only.
 */
export function GoldFrame({
  children,
  style,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const { inset, outerOpacity, innerOpacity } = ornament.frame;

  return (
    <View
      style={[
        styles.frame,
        { borderColor: withAlpha(colors.secondary, outerOpacity), borderRadius: radii.card },
        style,
      ]}>
      <View
        pointerEvents="none"
        style={[
          styles.frameInner,
          {
            top: inset,
            left: inset,
            right: inset,
            bottom: inset,
            borderColor: withAlpha(colors.secondary, innerOpacity),
            borderRadius: radii.card - inset,
          },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  diamond: {
    transform: [{ rotate: '45deg' }],
  },
  frame: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  frameInner: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
