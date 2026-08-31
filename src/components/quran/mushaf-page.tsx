import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { GoldFrame } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useChapters, usePageLineWords, useVerse } from '@/quran/hooks';
import { toArabicNumerals } from '@/quran/numerals';
import type { ArabicScript, MushafPage, Word } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, fontFamily } from '@/theme/typography';

/**
 * One page of the mushaf (spec §6.11, **stage 1**).
 *
 * Stage 1 is the layout data without the fonts. That is not a compromise, it is
 * the split the spec draws: the line table is a few hundred KB and buys page
 * numbers, page navigation and per-page bookmarks; the per-page glyph fonts are
 * tens of MB per layout and are a download (§4.3), post-launch. So this draws
 * the **real line breaks of the printed page** using the corpus's own Unicode
 * words, which is a genuine page view — the same ayah on the same line as the
 * printed mushaf — without the printer's hand justification.
 *
 * Three consequences of that, all of them §6.11's:
 *
 * - **The page is fixed geometry.** Font size comes from the page width, not
 *   from the reader's Arabic slider, and the slider is hidden in this mode
 *   rather than silently ignored.
 * - **Nothing is scraped off the page.** Every action resolves through the word
 *   ids in the line table back to `verse_texts`, which is what the tap handler
 *   passes up.
 * - **Dark mode inverts the ground, never the ink.** The page keeps the ivory
 *   and evergreen grounds of §5.1; there is no inverted-glyph mode.
 *
 * Unlike stage 2, this page *is* accessible — it is real text in a real font —
 * but the "open in reader" action stays, because it will not be once the glyph
 * fonts land.
 */

export function MushafPageView({
  page,
  script,
  onSelectVerse,
}: {
  page: MushafPage;
  script: ArabicScript;
  /** A word tapped: the verse it belongs to, resolved through the line table. */
  onSelectVerse: (verseId: number) => void;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const chapters = useChapters();
  const lineWords = usePageLineWords(page.lines, script);

  // Fixed geometry: the measure is the page, so the type size follows the page
  // width. Fifteen lines of a 604-page mushaf on a phone is about this.
  const fontSize = Math.max(18, Math.min(30, Math.round((width - spacing.xxl * 2) / 13)));
  const lineHeight = Math.round(fontSize * (script === 'indopak' ? 2.5 : 2.1));

  return (
    <View style={[styles.page, { width, backgroundColor: colors.base100 }]}>
      <View style={styles.header}>
        <Text variant="caption" style={styles.muted}>
          {page.surahs
            .map((surah) => chapters.find((chapter) => chapter.id === surah)?.nameSimple ?? '')
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Text variant="caption" style={styles.muted}>
          Juz {page.juz} · Hizb {page.hizb}
        </Text>
      </View>

      <View style={styles.lines}>
        {page.lines.map((line) => {
          if (line.type === 'surah_name') {
            const chapter = chapters.find((item) => item.id === line.surah);
            return (
              <SurahNameLine key={line.line} name={chapter?.nameArabic ?? ''} size={fontSize} />
            );
          }
          if (line.type === 'basmallah') {
            return <BasmalaLine key={line.line} script={script} size={fontSize} />;
          }
          return (
            <AyahLine
              key={line.line}
              words={lineWords.get(line.line) ?? []}
              script={script}
              fontSize={fontSize}
              lineHeight={lineHeight}
              centered={line.isCentered}
              onSelectVerse={onSelectVerse}
            />
          );
        })}
      </View>

      <View style={styles.footer}>
        <GoldFrame style={styles.pageNumber}>
          <Text
            style={{ fontFamily: fontFamily.naskh, fontSize: 14, color: colors.primary }}
            accessibilityLabel={`Page ${page.page}`}>
            {toArabicNumerals(page.page)}
          </Text>
        </GoldFrame>
      </View>
    </View>
  );
}

/**
 * One printed line.
 *
 * The words come straight out of `word_texts` for the line's own range, so the
 * break is the mushaf's rather than the layout engine's — which is the whole
 * reason page mode exists (§6.11: memorisation is spatial). Justification is
 * `space-between` on a single row rather than the printer's letter-form
 * stretching, and that difference is exactly what stage 2's fonts fix.
 */
function AyahLine({
  words,
  script,
  fontSize,
  lineHeight,
  centered,
  onSelectVerse,
}: {
  words: readonly Word[];
  script: ArabicScript;
  fontSize: number;
  lineHeight: number;
  centered: boolean;
  onSelectVerse: (verseId: number) => void;
}) {
  const colors = useColors();

  return (
    <View
      style={[
        styles.line,
        { minHeight: lineHeight },
        centered ? styles.lineCentered : styles.lineJustified,
      ]}>
      {words.map((word) =>
        word.text === '' ? null : (
          <Pressable
            key={word.id}
            onPress={() => onSelectVerse(word.verseId)}
            accessibilityRole="button"
            accessibilityLabel={`Ayah ${word.location.split(':').slice(0, 2).join(':')}`}
            hitSlop={4}>
            <Text
              style={{
                fontFamily: arabicFontFamily(script),
                fontSize,
                lineHeight,
                color: colors.baseContent,
              }}
              {...arabicTextFeatures}>
              {word.text}
            </Text>
          </Pressable>
        )
      )}
    </View>
  );
}

function SurahNameLine({ name, size }: { name: string; size: number }) {
  const colors = useColors();
  return (
    <View style={styles.ornamentLine}>
      <GoldFrame style={styles.surahFrame}>
        <Text
          style={{
            fontFamily: fontFamily.naskh,
            fontSize: Math.round(size * 0.9),
            lineHeight: Math.round(size * 2),
            color: colors.primary,
            textAlign: 'center',
          }}
          {...arabicTextFeatures}>
          {name}
        </Text>
      </GoldFrame>
    </View>
  );
}

/**
 * The basmala line, read back out of the corpus as verse 1:1 in the active
 * script — scripture is never a literal in source (§6.4), and a page in IndoPak
 * would otherwise print a Uthmani basmala.
 */
function BasmalaLine({ script, size }: { script: ArabicScript; size: number }) {
  const colors = useColors();
  const basmala = useVerse('1:1', { script });
  if (!basmala) return null;

  return (
    <View style={styles.ornamentLine}>
      <Text
        style={{
          fontFamily: arabicFontFamily(script),
          fontSize: Math.round(size * 0.85),
          lineHeight: Math.round(size * 2),
          color: withAlpha(colors.baseContent, 0.9),
          textAlign: 'center',
        }}
        {...arabicTextFeatures}>
        {basmala.text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: spacing.xxl, paddingVertical: spacing.lg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
  },
  muted: { opacity: 0.6 },
  lines: { flex: 1, justifyContent: 'space-evenly' },
  line: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  lineJustified: { justifyContent: 'space-between' },
  lineCentered: { justifyContent: 'center', gap: spacing.sm },
  ornamentLine: { alignItems: 'center', justifyContent: 'center' },
  surahFrame: { paddingHorizontal: spacing.xl, paddingVertical: spacing.xs },
  footer: { alignItems: 'center', paddingTop: spacing.sm },
  pageNumber: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
});
