import { useMemo } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type TextStyle } from 'react-native';

import { usePlayback, usePlayheadMs } from '@/audio/player';
import { loadGaplessSurah, windowOf } from '@/audio/surah-recitation';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { useDisplaySettings, type DisplaySettings } from '@/quran/display';
import { useSurah, useWords } from '@/quran/hooks';
import { useReadingSettings } from '@/quran/preferences';
import type { ArabicScript, VerseContent, Word } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicLineHeight, arabicTextFeatures, fontFamily } from '@/theme/typography';

/**
 * The player's text panel — §6.9's "lyrics view", the artwork area flipped to
 * the recitation's own words.
 *
 * Five things here are decisions rather than layout:
 *
 * - **Only the recited row reads the playhead.** The playhead moves ten times a
 *   second, and `usePlayheadMs`'s own comment asks for the smallest possible
 *   subscriber. So `RecitedRow` is a component for no other reason than to own
 *   that subscription: the dimmed neighbours are rendered by `TextPanel`, which
 *   re-renders when `current` changes and not before. Lifting the hook one
 *   level would put every visible ayah's Arabic through layout at 10 Hz, which
 *   is the exact cost the external store was built to avoid.
 * - **Five ayahs, and the panel does not scroll.** Two either side of the
 *   recited one, centred in a clipped box. A window rather than the whole surah
 *   because `getSurah` is a range read and `getWords` — the one query whose cost
 *   is what you ask of it — is asked for a single ayah, the recited one, which
 *   is also the only ayah whose words can be addressed. And a *fixed* column
 *   rather than a `ScrollView` because the player screen is already scrollable:
 *   a nested vertical scroller would take the gesture away from it, and reading
 *   around the recitation is the reader's job, not this panel's. The text still
 *   advances — the column re-centres as the ayah changes — which is the movement
 *   §6.9 asks for; what is given up is dragging it, deliberately.
 * - **One translation line, not the reader's whole set.** §6.9 says "an optional
 *   single translation line", so only the first chosen source is even queried.
 *   That is a cost decision as much as a visual one: four translations under
 *   five ayahs is the reader's card, and the reader is one tab away.
 * - **Tapping seeks in surah mode and nothing in ayah mode, with no affordance
 *   either way it cannot act.** A surah is one file, so an ayah has a start in
 *   milliseconds and the tap is a seek. In ayah mode each ayah is its own file
 *   and there is no millisecond inside the current source that means "ayah 12";
 *   loading that file would mean rebuilding the queue behind the engine's back,
 *   from a panel, so the rows are simply not pressable and say so through
 *   `accessibilityRole`. A dead button is worse than no button (§9).
 * - **No ayah numbers.** The player draws "Ayah 45 of 286" above this box; a
 *   badge on every line would make the lyrics view the reader's card again.
 *
 * The three corpus facts in `ayah-card.tsx` apply here unchanged, and the
 * highlight is composed the same way: the recited ayah is drawn as spans of its
 * own `word_texts` rows because a highlight has to address one word at a time,
 * every other ayah is the verbatim `verse_texts` string, empty word tokens are
 * skipped rather than dropped so positions stay aligned with the timings, and
 * the trailing numeral is not scripture and is never drawn.
 */

/** Ayahs shown either side of the recited one. */
const NEIGHBOURS = 2;

/** Stable identity, so the words read does not re-run on every render. */
const NO_VERSES: number[] = [];

export function TextPanel({
  height,
  onLongPressAyah,
}: {
  height: number;
  /** Omitted until §6.9's long-press sheet exists; no affordance is drawn then. */
  onLongPressAyah?: (content: VerseContent) => void;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const db = useQuranDb();
  const playback = usePlayback();
  const { script, translations, translationIds } = useReadingSettings();
  const display = useDisplaySettings();

  const current = playback?.current ?? null;
  const surah = current?.surah ?? 0;
  const ayah = current?.ayah ?? 0;

  // Only the first chosen translation is asked for — §6.9's single line.
  const readOptions = useMemo(
    () => ({
      script,
      translations: translationIds.length > 0 ? translationIds.slice(0, 1) : [],
    }),
    [script, translationIds]
  );

  const verses = useSurah(surah, readOptions, {
    fromAyah: Math.max(1, ayah - NEIGHBOURS),
    toAyah: ayah + NEIGHBOURS,
  });

  // The recited ayah alone. `getWords` costs what it is asked for, and no other
  // row has a word to light up.
  const wordIds = useMemo(
    () => (current ? [current.verseId] : NO_VERSES),
    [current]
  );
  const words = useWords(wordIds, script);

  // Surah mode's ayah starts, for the tap. A synchronous corpus read (§9), and
  // only in the mode that has a millisecond to offer.
  const mode = playback?.mode ?? null;
  const reciter = playback?.reciter ?? null;
  const gapless = useMemo(
    () => (mode === 'surah' && reciter && surah > 0 ? loadGaplessSurah(db, reciter, surah) : null),
    [db, mode, reciter, surah]
  );

  const rtl = translations[0]?.direction === 'rtl';
  const seek = playback?.seek;

  if (!playback || !current) {
    return (
      <View style={[styles.root, styles.centred, { height, backgroundColor: colors.base200 }]}>
        <Text variant="caption" style={{ color: withAlpha(colors.baseContent, 0.7) }}>
          Nothing is playing.
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.root, styles.column, { height, backgroundColor: colors.base200 }]}
      accessibilityLabel={`Recitation text, surah ${current.surah}`}>
      {verses.map((content) => {
        const reciting = content.verse.ayah === current.ayah;
        const startMs = gapless ? windowOf(gapless, content.verse.ayah)?.startMs : undefined;
        const onPress = startMs !== undefined && seek ? () => seek(startMs) : undefined;
        const onLongPress = onLongPressAyah
          ? () => onLongPressAyah(content)
          : undefined;

        if (reciting) {
          return (
            <RecitedRow
              key={content.verse.verseKey}
              content={content}
              script={script}
              display={display}
              width={width}
              words={words.get(content.verse.id)}
              rtl={rtl}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        }

        return (
          <AyahRow
            key={content.verse.verseKey}
            content={content}
            script={script}
            display={display}
            width={width}
            rtl={rtl}
            // The ayah next to the recited one is still readable; two away is
            // context, not text. Opacity, never a second colour — §5 keeps the
            // Arabic on one ink.
            dim={Math.abs(content.verse.ayah - current.ayah) === 1 ? 0.5 : 0.28}
            onPress={onPress}
            onLongPress={onLongPress}
          />
        );
      })}
    </View>
  );
}

/**
 * The recited ayah, and **the only subscriber to the playhead in this file**.
 *
 * It exists for that reason alone: `usePlayheadMs` fires ten times a second, so
 * whatever calls it re-renders at that rate, and here that is one ayah's spans
 * rather than the whole panel.
 */
function RecitedRow({
  content,
  script,
  display,
  width,
  words,
  rtl,
  onPress,
  onLongPress,
}: {
  content: VerseContent;
  script: ArabicScript;
  display: DisplaySettings;
  width: number;
  words: readonly Word[] | undefined;
  rtl: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const colors = useColors();
  const playback = usePlayback();
  const playheadMs = usePlayheadMs();

  const highlightWord = playback ? playback.wordPositionAt(playheadMs) : null;

  return (
    <AyahRow
      content={content}
      script={script}
      display={display}
      width={width}
      words={words}
      highlightWord={highlightWord}
      rtl={rtl}
      reciting
      // The recited line is marked by its ground, as in the reader's card: a
      // moving outline reads as a selection the listener made.
      ground={withAlpha(colors.primary, 0.08)}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  );
}

/**
 * One line of the panel. Pressable only where there is something to press — a
 * seek in surah mode, a long-press sheet once the caller supplies one.
 */
function AyahRow({
  content,
  script,
  display,
  width,
  words,
  highlightWord = null,
  rtl,
  reciting = false,
  dim = 1,
  ground,
  onPress,
  onLongPress,
}: {
  content: VerseContent;
  script: ArabicScript;
  display: DisplaySettings;
  width: number;
  words?: readonly Word[];
  highlightWord?: number | null;
  rtl: boolean;
  reciting?: boolean;
  dim?: number;
  ground?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const colors = useColors();
  const { verse } = content;

  const arabicStyle: TextStyle = {
    fontFamily: arabicFontFamily(script),
    fontSize: display.arabicSize,
    lineHeight: arabicLineHeight(script, display.arabicSize, width),
    color: colors.baseContent,
    textAlign: 'center',
    writingDirection: 'rtl',
  };

  const translation = content.translations[0];
  const interactive = onPress !== undefined || onLongPress !== undefined;

  const body = (pressed: boolean) => (
    <View
      style={[
        styles.row,
        { opacity: dim },
        ground ? { backgroundColor: ground, borderRadius: radii.card } : null,
        pressed ? { backgroundColor: withAlpha(colors.baseContent, 0.08), borderRadius: radii.card } : null,
      ]}>
      {reciting && highlightWord !== null && words ? (
        <Text style={arabicStyle} {...arabicTextFeatures}>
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
        <Text style={arabicStyle} {...arabicTextFeatures}>
          {content.text}
        </Text>
      )}

      {translation ? (
        <Text
          numberOfLines={2}
          style={{
            // Bricolage has no Arabic coverage, so an RTL translation needs the
            // naskh face — the same rule the reader's card follows.
            fontFamily: rtl ? fontFamily.naskh : fontFamily.regular,
            fontSize: display.translationSize,
            lineHeight: Math.round(display.translationSize * (rtl ? 2 : 1.55)),
            color: withAlpha(colors.baseContent, reciting ? 0.85 : 0.7),
            textAlign: 'center',
            writingDirection: rtl ? 'rtl' : 'ltr',
          }}>
          {translation.text}
        </Text>
      ) : null}
    </View>
  );

  if (!interactive) return body(false);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole="button"
      accessibilityLabel={
        onPress
          ? `Ayah ${verse.verseKey}, play from here`
          : `Ayah ${verse.verseKey}, actions`
      }>
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    borderRadius: radii.card,
    // A small box clips rather than overflowing the artwork slot: the recited
    // line stays centred and the neighbours are trimmed from the outside in.
    overflow: 'hidden',
  },
  column: { justifyContent: 'center', paddingHorizontal: spacing.lg },
  centred: { alignItems: 'center', justifyContent: 'center' },
  row: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, gap: spacing.xs },
});
