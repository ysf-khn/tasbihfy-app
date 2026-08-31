import { Link } from 'expo-router';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { LatticeFade } from '@/components/geometry/lattice';
import { GoldFrame, HeadingRule, OrnamentDivider } from '@/components/geometry/ornaments';
import { StarBadge } from '@/components/geometry/star-badge';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import type { ColorTokens } from '@/theme/palette';
import { useTheme, type ThemePreference } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import {
  ARABIC_SIZE_STEPS,
  DEFAULT_ARABIC_SIZE_STEP,
  arabicFontFamily,
  arabicLineHeight,
  textVariants,
} from '@/theme/typography';

const FADES: LatticeFade[] = ['default', 'top', 'edges', 'left', 'flat'];

const SWATCHES: (keyof ColorTokens)[] = [
  'primary',
  'secondary',
  'accent',
  'neutral',
  'base200',
  'base300',
  'info',
  'success',
  'warning',
  'error',
];

const THEME_OPTIONS: ThemePreference[] = ['system', 'light', 'dark'];

/** A dhikr phrase, not a Quran quotation — the Quran datasets land in M1's data pass. */
const ARABIC_SAMPLE = 'سُبْحَانَ اللّٰه';

/**
 * Foundation reference screen. Not a product screen — it renders every piece of
 * the design language (spec section 5) so the tokens, lattice, and ornaments can
 * be checked on a real device before any feature is built on them.
 */
export default function FoundationScreen() {
  const { colors, preference, setPreference } = useTheme();
  const { width } = useWindowDimensions();

  const arabicSize = ARABIC_SIZE_STEPS[DEFAULT_ARABIC_SIZE_STEP];

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View>
            <Text variant="display">Tasbihfy</Text>
            <Text variant="caption" style={styles.muted}>
              Design foundation — emerald and gold on warm ivory
            </Text>
            <HeadingRule />
          </View>

          {/* The other reference screen: the corpus, not the design language. */}
          <Link
            href="/quran-check"
            style={[
              styles.chip,
              styles.link,
              textVariants.label,
              { color: colors.primary, borderColor: colors.base300 },
            ]}>
            Quran corpus check →
          </Link>

          <Panel tone="neutral" lattice="left" style={styles.hero}>
            <View style={styles.heroRow}>
              <StarBadge size={56} fill={colors.secondary}>
                <Text variant="heading" style={{ color: colors.secondaryContent }}>
                  1
                </Text>
              </StarBadge>
              <View style={styles.heroCopy}>
                <Text variant="title" style={{ color: colors.neutralContent }}>
                  Evergreen panel
                </Text>
                <Text
                  variant="caption"
                  style={{ color: colors.neutralContent, opacity: 0.75 }}>
                  Lattice in cream, faded from the top-left
                </Text>
              </View>
            </View>
            <Text
              style={{
                color: colors.neutralContent,
                fontFamily: arabicFontFamily('uthmani'),
                fontSize: arabicSize,
                lineHeight: arabicLineHeight('uthmani', arabicSize, width),
                textAlign: 'right',
                writingDirection: 'rtl',
              }}>
              {ARABIC_SAMPLE}
            </Text>
          </Panel>

          <OrnamentDivider />

          <Section title="Lattice fades">
            <View style={styles.fadeGrid}>
              {FADES.map((fade) => (
                <Panel key={fade} lattice={fade} style={styles.fadeTile}>
                  <Text variant="label">{fade}</Text>
                </Panel>
              ))}
              <Panel lattice="default" density="dense" style={styles.fadeTile}>
                <Text variant="label">dense</Text>
              </Panel>
            </View>
          </Section>

          <Section title="Star-8 badge">
            <View style={styles.row}>
              <StarBadge size={44}>
                <Text variant="label" style={{ color: colors.primaryContent }}>
                  36
                </Text>
              </StarBadge>
              <StarBadge size={44} fill={colors.secondary}>
                <Text variant="label" style={{ color: colors.secondaryContent }}>
                  99
                </Text>
              </StarBadge>
              <StarBadge size={44} fill={colors.base200} outline>
                <Text variant="label" color="primary">
                  7
                </Text>
              </StarBadge>
              <StarBadge size={64} fill={colors.primary} />
            </View>
          </Section>

          <Section title="Gold frame">
            <GoldFrame style={[styles.frame, { backgroundColor: colors.base200 }]}>
              <Text variant="heading">Double frame</Text>
              <Text variant="caption" style={styles.muted}>
                Hero and share surfaces only
              </Text>
            </GoldFrame>
          </Section>

          <Section title="Typography">
            {(Object.keys(textVariants) as (keyof typeof textVariants)[]).map((variant) => (
              <Text key={variant} variant={variant}>
                {variant} — The night journey
              </Text>
            ))}
          </Section>

          <Section title="Tokens">
            <View style={styles.swatchGrid}>
              {SWATCHES.map((token) => (
                <View key={token} style={styles.swatch}>
                  <View
                    style={[
                      styles.swatchChip,
                      { backgroundColor: colors[token], borderColor: colors.base300 },
                    ]}
                  />
                  <Text variant="caption">{token}</Text>
                </View>
              ))}
            </View>
          </Section>

          <Section title="Theme">
            <View style={styles.row}>
              {THEME_OPTIONS.map((option) => {
                const active = preference === option;
                return (
                  <Text
                    key={option}
                    variant="label"
                    onPress={() => setPreference(option)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primary : colors.base200,
                        color: active ? colors.primaryContent : colors.baseContent,
                        borderColor: colors.base300,
                      },
                    ]}>
                    {option}
                  </Text>
                );
              })}
            </View>
          </Section>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View>
      <Text variant="heading">{title}</Text>
      <HeadingRule />
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    padding: spacing.lg,
    gap: spacing.xl,
    paddingBottom: spacing.huge,
  },
  muted: { opacity: 0.7 },
  hero: { gap: spacing.lg },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  heroCopy: { flex: 1, gap: spacing.xs },
  sectionBody: { marginTop: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  fadeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  fadeTile: { width: 104, height: 88, justifyContent: 'flex-end' },
  frame: { padding: spacing.lg, gap: spacing.xs },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  swatch: { alignItems: 'center', gap: spacing.xs, width: 72 },
  swatchChip: {
    width: 44,
    height: 44,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  link: { alignSelf: 'flex-start' },
});
