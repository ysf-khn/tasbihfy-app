import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { spacing } from '@/theme/tokens';
import { arabicTextFeatures, fontFamily } from '@/theme/typography';

/**
 * A tafsir passage (spec §6.4's tafsir viewer).
 *
 * Tafsirs are published as HTML, which is a document format rather than a
 * rendering instruction — so this reduces one to the two kinds of block a
 * commentary actually has, a heading and a paragraph, instead of pulling in an
 * HTML engine to honour markup nobody wrote on purpose.
 *
 * **Arabic inside the commentary is detected, not tagged.** Sources are
 * inconsistent about marking the ayahs they quote, so a block that is mostly
 * Arabic is set in naskh and right-aligned. Getting that wrong sets one line in
 * the wrong face; not doing it renders every quoted ayah as tofu in a Latin
 * font, which is the same bug the imlaei script taught us at build time.
 */

type Block = { kind: 'heading' | 'paragraph'; text: string; arabic: boolean };

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.toLowerCase().startsWith('#x')) {
      return String.fromCodePoint(parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) return String.fromCodePoint(Number(entity.slice(1)));
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Arabic letters as a share of the letters present, ignoring punctuation. */
function isMostlyArabic(text: string): boolean {
  const arabic = text.match(/[؀-ۿ]/gu)?.length ?? 0;
  const latin = text.match(/[a-z]/giu)?.length ?? 0;
  return arabic > 0 && arabic > latin;
}

/**
 * Splits the source into blocks: closing block tags are boundaries, `<br>` is a
 * newline, every other tag is dropped, and runs of whitespace collapse.
 */
export function parseTafsir(html: string): Block[] {
  // A sentinel, not a space — the split is on block boundaries, and every other
  // space in a commentary is a word boundary.
  const BREAK = '\u0000';

  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, BREAK)
    .split(BREAK)
    .map((chunk) => {
      const heading = /<h[1-6][^>]*>/i.test(chunk);
      const text = decode(chunk.replace(/<[^>]*>/g, ''))
        .replace(/[^\S\n]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return {
        kind: heading ? ('heading' as const) : ('paragraph' as const),
        text,
        arabic: isMostlyArabic(text),
      };
    })
    .filter((block) => block.text.length > 0);
}

export function TafsirText({
  html,
  size = 15,
  direction = 'ltr',
}: {
  html: string;
  size?: number;
  /** The tafsir's own language direction — Urdu and Arabic commentaries are RTL. */
  direction?: 'ltr' | 'rtl';
}) {
  const colors = useColors();
  const blocks = parseTafsir(html);

  return (
    <View style={styles.root}>
      {blocks.map((block, index) => {
        const rtl = block.arabic || direction === 'rtl';
        if (block.kind === 'heading') {
          return (
            <Text
              key={index}
              variant="heading"
              style={[
                styles.heading,
                { color: colors.primary, textAlign: rtl ? 'right' : 'left' },
              ]}>
              {block.text}
            </Text>
          );
        }
        return (
          <Text
            key={index}
            style={{
              // Bricolage has no Arabic coverage, so an Arabic block takes the
              // naskh face — the same rule the ayah card follows for an RTL
              // translation.
              fontFamily: rtl ? fontFamily.naskh : fontFamily.regular,
              fontSize: rtl ? Math.round(size * 1.2) : size,
              lineHeight: Math.round(size * (rtl ? 2.1 : 1.6)),
              color: withAlpha(colors.baseContent, 0.92),
              textAlign: rtl ? 'right' : 'left',
              writingDirection: rtl ? 'rtl' : 'ltr',
            }}
            {...(rtl ? arabicTextFeatures : null)}>
            {block.text}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.lg },
  heading: { marginTop: spacing.sm },
});
