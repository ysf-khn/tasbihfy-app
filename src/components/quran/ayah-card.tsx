import { Pressable, StyleSheet, View, type TextStyle } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Text } from '@/components/ui/text';
import type { DisplaySettings } from '@/quran/display';
import { toArabicNumerals } from '@/quran/numerals';
import type { ArabicScript, TranslationSource, VerseContent, Word } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import {
  arabicFontFamily,
  arabicLineHeight,
  arabicTextFeatures,
  fontFamily,
} from '@/theme/typography';

/** U+06E9, the mushaf's own place-of-sajdah mark. */
const SAJDAH_MARK = '۩';

type AyahCardProps = {
  content: VerseContent;
  script: ArabicScript;
  /** The chosen sources, for their names. Index-aligned with `content.translations`. */
  translations: readonly TranslationSource[];
  display: DisplaySettings;
  /**
   * Supplied when word-by-word is on and this ayah is on screen, and also while
   * this ayah is being recited — the word highlight is drawn from the same rows.
   */
  words?: readonly Word[];
  /** Screen width — IndoPak takes tighter leading on a narrow screen (§5.2). */
  width: number;
  bookmarked?: boolean;
  /** True while this is the ayah the player is reciting. */
  reciting?: boolean;
  /** The word position being recited, or null between words and when idle. */
  highlightWord?: number | null;
  onLongPress?: () => void;
  /** Page number under the active layout, shown only when one is bundled (§6.11). */
  page?: number | null;
};

/**
 * One ayah in the translation view of the reader (spec §6.4).
 *
 * Four things here are corpus facts rather than styling choices:
 *
 * - **The ayah number is drawn, not read.** `verse_texts` ends at the last word
 *   of the ayah; QUL keeps the trailing numeral as a separate word row. So the
 *   marker is ours to render, which is also what lets it be toggled off.
 * - **The number stays in naskh even in IndoPak** (§5.2) — Nastaleeq numerals
 *   are too thin and too tall-lined to read at badge size.
 * - **Empty word tokens are skipped, not dropped.** Exactly one word in the
 *   corpus is blank (`2:181:15` in `uthmani_simple`); rendering nothing for it
 *   keeps positions aligned with the other scripts, which is what the audio
 *   timestamps key on.
 * - **The running text is only ever re-composed from words while the highlight
 *   needs it.** Word-level highlight has to address one word at a time, so a
 *   recited ayah is drawn as spans of its own `word_texts` rows; every other
 *   ayah is the verbatim `verse_texts` string. The words are the same corpus
 *   text and are not edited — the space between them is the composition, not
 *   the scripture (§1 rule 5).
 */
export function AyahCard({
  content,
  script,
  translations,
  display,
  words,
  width,
  bookmarked = false,
  reciting = false,
  highlightWord = null,
  onLongPress,
  page = null,
}: AyahCardProps) {
  const colors = useColors();
  const { verse } = content;

  const arabicStyle: TextStyle = {
    fontFamily: arabicFontFamily(script),
    fontSize: display.arabicSize,
    lineHeight: arabicLineHeight(script, display.arabicSize, width),
    color: colors.baseContent,
    textAlign: 'right',
    writingDirection: 'rtl',
  };

  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole={onLongPress ? 'button' : undefined}
      accessibilityLabel={onLongPress ? `Ayah ${verse.verseKey}, actions` : undefined}
      style={[
        styles.card,
        { borderBottomColor: colors.base300 },
        // The recited ayah is marked by its ground rather than by a border:
        // a moving outline reads as a selection the user made.
        reciting && { backgroundColor: withAlpha(colors.primary, 0.06), borderRadius: radii.card },
      ]}>
      <View style={styles.header}>
        {display.showVerseNumbers ? (
          <StarBadge size={30} fill={reciting ? colors.primary : colors.base200} outline>
            <Text
              style={{
                fontFamily: fontFamily.naskh,
                fontSize: verse.ayah > 99 ? 10 : 12,
                color: reciting ? colors.primaryContent : colors.primary,
              }}>
              {toArabicNumerals(verse.ayah)}
            </Text>
          </StarBadge>
        ) : null}
        <Text variant="caption" style={[styles.meta, { color: colors.baseContent }]}>
          {verse.verseKey} · Juz {verse.juz}
          {page !== null ? ` · Page ${page}` : ''}
        </Text>
        {bookmarked ? (
          <Text variant="caption" style={{ color: colors.secondary }} accessibilityLabel="Bookmarked">
            ★
          </Text>
        ) : null}
        {verse.sajdah ? (
          <Text
            variant="caption"
            style={{ color: colors.secondary }}
            accessibilityLabel={`Sajdah, ${verse.sajdah}`}>
            {SAJDAH_MARK} {verse.sajdah === 'required' ? 'Sajdah' : 'Sajdah (optional)'}
          </Text>
        ) : null}
      </View>

      {display.showWordByWord && words ? (
        <WordByWord
          words={words}
          script={script}
          display={display}
          highlightWord={highlightWord}
        />
      ) : reciting && highlightWord !== null && words ? (
        <Text style={[arabicStyle, styles.arabic]} {...arabicTextFeatures}>
          {words.map((word) =>
            word.isEndOfAyah || word.text === '' ? null : (
              <Text
                key={word.id}
                style={
                  word.position === highlightWord
                    ? { color: colors.primary, backgroundColor: withAlpha(colors.secondary, 0.22) }
                    : undefined
                }>
                {word.text}{' '}
              </Text>
            )
          )}
        </Text>
      ) : (
        <Text style={[arabicStyle, styles.arabic]} {...arabicTextFeatures}>
          {content.text}
        </Text>
      )}

      {display.showTransliteration && content.transliteration ? (
        <Text
          variant="body"
          style={[styles.transliteration, { color: withAlpha(colors.baseContent, 0.75) }]}>
          {content.transliteration}
        </Text>
      ) : null}

      {content.translations.map((translation) => {
        const source = translations.find((item) => item.id === translation.sourceId);
        const rtl = source?.direction === 'rtl';
        return (
          <View key={translation.sourceId} style={styles.translation}>
            {translations.length > 1 && source ? (
              <Text variant="caption" style={[styles.sourceName, { color: colors.primary }]}>
                {source.name}
              </Text>
            ) : null}
            <Text
              style={{
                // Bricolage has no Arabic coverage, so an RTL translation needs
                // the naskh face. Urdu really wants Nastaleeq; that is a v2
                // font, not a reason to render tofu now.
                fontFamily: rtl ? fontFamily.naskh : fontFamily.regular,
                fontSize: display.translationSize,
                lineHeight: Math.round(display.translationSize * (rtl ? 2 : 1.55)),
                color: colors.baseContent,
                textAlign: rtl ? 'right' : 'left',
                writingDirection: rtl ? 'rtl' : 'ltr',
              }}>
              {translation.text}
            </Text>
          </View>
        );
      })}
    </Pressable>
  );
}

/**
 * The word-by-word view: each word with its gloss under it, laid out
 * right-to-left so the words read in their own order.
 */
function WordByWord({
  words,
  script,
  display,
  highlightWord,
}: {
  words: readonly Word[];
  script: ArabicScript;
  display: DisplaySettings;
  highlightWord: number | null;
}) {
  const colors = useColors();
  const size = Math.round(display.arabicSize * 0.8);

  return (
    <View style={styles.words}>
      {words.map((word) => {
        // The trailing numeral is a marker, not scripture — the card draws its
        // own, and glossing it as "(2)" would be noise.
        if (word.isEndOfAyah || word.text === '') return null;
        const lit = word.position === highlightWord;
        return (
          <View
            key={word.id}
            style={[
              styles.word,
              lit && {
                backgroundColor: withAlpha(colors.secondary, 0.22),
                borderRadius: radii.field,
              },
            ]}>
            <Text
              style={{
                fontFamily: arabicFontFamily(script),
                fontSize: size,
                lineHeight: Math.round(size * 1.9),
                color: lit ? colors.primary : colors.baseContent,
              }}
              {...arabicTextFeatures}>
              {word.text}
            </Text>
            {word.transliteration ? (
              <Text variant="caption" style={{ color: colors.primary }}>
                {word.transliteration}
              </Text>
            ) : null}
            {word.translation ? (
              <Text variant="caption" style={{ color: withAlpha(colors.baseContent, 0.7) }}>
                {word.translation}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.xs,
    gap: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  meta: { flex: 1, opacity: 0.6 },
  arabic: { marginTop: spacing.xs },
  transliteration: { fontStyle: 'italic' },
  translation: { gap: spacing.xs },
  sourceName: { textTransform: 'uppercase', letterSpacing: 0.6 },
  words: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: spacing.md,
    justifyContent: 'flex-start',
  },
  word: { alignItems: 'center', gap: 2, maxWidth: 160, paddingHorizontal: spacing.xs },
});
