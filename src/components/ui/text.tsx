import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import type { ColorTokens } from '@/theme/palette';
import { useColors } from '@/theme/theme-provider';
import { textVariants, type TextVariant } from '@/theme/typography';

type TextProps = RNTextProps & {
  variant?: TextVariant;
  /** Semantic colour token. Components never pass raw hex. */
  color?: keyof ColorTokens;
};

export function Text({ variant = 'body', color = 'baseContent', style, ...rest }: TextProps) {
  const colors = useColors();
  const base: TextStyle = { ...textVariants[variant], color: colors[color] };
  return <RNText {...rest} style={[base, style]} />;
}
