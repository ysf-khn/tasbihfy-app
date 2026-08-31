import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewToken,
} from 'react-native';

import { AyahCard } from '@/components/quran/ayah-card';
import { OrnamentDivider } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useDisplaySettings } from '@/quran/display';
import { useChapter, useSurah, useVerse, useWords } from '@/quran/hooks';
import { recordReadingPosition, readingPositionFor } from '@/quran/position';
import { useReadingSettings } from '@/quran/preferences';
import type { ArabicScript, VerseContent } from '@/quran/types';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, fontFamily } from '@/theme/typography';

/** Stable identity so `useWords` does not re-query when word-by-word is off. */
const NO_VERSES: number[] = [];

/**
 * The reader (spec §6.4), in its translation view. Mushaf page mode is the same
 * reader's second view and lands with §6.11.
 *
 * Two of the choices here are about the list rather than the text:
 *
 * - **Word-by-word only queries the ayahs on screen.** `getWords` is the one
 *   read whose cost scales with how much is asked for — every word of
 *   Al-Baqarah is an order of magnitude more expensive than its ayahs — so its
 *   contract is that callers pass the visible window. That is what
 *   `onViewableItemsChanged` is feeding here, not just position tracking.
 * - **The native header is used rather than a drawn one.** It gives the back
 *   affordance, the swipe gesture, and the collapsing title for free, and the
 *   navigation theme already carries the app's palette. Only the fonts are
 *   overridden.
 */
export default function ReaderScreen() {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ surah: string }>();
  const surah = Number(params.surah);

  const { script, translations, translationIds } = useReadingSettings();
  const display = useDisplaySettings();

  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );

  const chapter = useChapter(surah);
  const verses = useSurah(surah, readOptions);

  const [visibleIds, setVisibleIds] = useState<number[]>(NO_VERSES);
  const words = useWords(display.showWordByWord ? visibleIds : NO_VERSES, script);

  const listRef = useRef<FlatList<VerseContent>>(null);

  // FlatList treats a changed `onViewableItemsChanged` as an error, so this has
  // to be stable. It closes over nothing: the surah and ayah both come off the
  // verse that is actually on screen, which is also the only reading of
  // "position" that cannot drift from what the user is looking at.
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<VerseContent>[] }) => {
      const visible = viewableItems.map((token) => token.item).filter(Boolean);
      if (visible.length === 0) return;

      const top = visible[0].verse;
      recordReadingPosition(top.surah, top.ayah);
      setVisibleIds((current) => {
        const next = visible.map((content) => content.verse.id);
        const same = current.length === next.length && current.every((id, i) => id === next[i]);
        return same ? current : next;
      });
    },
    []
  );

  // Open where this surah was left. Restored once per surah, and never against
  // the user: if they have already scrolled, the guard has long since flipped.
  const restored = useRef(0);
  useEffect(() => {
    if (restored.current === surah || verses.length === 0) return;
    restored.current = surah;

    const ayah = readingPositionFor(surah);
    if (ayah <= 1) return;
    listRef.current?.scrollToIndex({ index: ayah - 1, animated: false });
  }, [surah, verses.length]);

  if (!chapter) {
    return (
      <View style={[styles.root, styles.centred, { backgroundColor: colors.base100 }]}>
        <Stack.Screen options={{ headerShown: true, title: 'Not found' }} />
        <Text variant="body">There is no surah {params.surah}.</Text>
      </View>
    );
  }

  return (
    <View collapsable={false} style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: chapter.nameSimple,
          headerTitleStyle: { fontFamily: fontFamily.semibold },
          headerRight: () => <DisplayButton />,
        }}
      />
      <FlatList
        ref={listRef}
        data={verses}
        keyExtractor={(content) => content.verse.verseKey}
        contentContainerStyle={styles.content}
        // The reader is the one list where a wide window is wasteful: every
        // ayah card carries a Skia badge and up to four translations.
        initialNumToRender={8}
        windowSize={5}
        onViewableItemsChanged={onViewableItemsChanged}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // Heights vary with script, size, and translation count, so there is
          // no `getItemLayout` to give. Jump to the estimate, then land exactly
          // once the target has been measured.
          listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
          setTimeout(
            () => listRef.current?.scrollToIndex({ index, animated: false }),
            120
          );
        }}
        ListHeaderComponent={
          <SurahHeading
            nameArabic={chapter.nameArabic}
            nameComplex={chapter.nameComplex ?? chapter.nameSimple}
            revelationPlace={chapter.revelationPlace}
            versesCount={chapter.versesCount}
            showBismillah={chapter.bismillahPre}
            script={script}
            arabicSize={display.arabicSize}
          />
        }
        renderItem={({ item }) => (
          <AyahCard
            content={item}
            script={script}
            translations={translations}
            display={display}
            words={words.get(item.verse.id)}
            width={width}
          />
        )}
      />
    </View>
  );
}

function DisplayButton() {
  const colors = useColors();
  return (
    <Link href="/quran/display" asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Display settings"
        style={styles.headerButton}>
        <Text style={{ fontFamily: fontFamily.semibold, fontSize: 16, color: colors.primary }}>
          Aa
        </Text>
      </Pressable>
    </Link>
  );
}

/**
 * The surah's own heading, and the basmala where it is printed above the surah
 * rather than being part of it — false for exactly Al-Fatihah, where it is ayah
 * 1, and At-Tawbah, which has none.
 *
 * The basmala text is read out of the corpus as verse 1:1 rather than written
 * into this file. Scripture is never a literal in source: it would be one more
 * copy to keep correct, and it would only exist in one script when the reader
 * offers four.
 */
function SurahHeading({
  nameArabic,
  nameComplex,
  revelationPlace,
  versesCount,
  showBismillah,
  script,
  arabicSize,
}: {
  nameArabic: string;
  nameComplex: string;
  revelationPlace: string | null;
  versesCount: number;
  showBismillah: boolean;
  script: ArabicScript;
  arabicSize: number;
}) {
  const colors = useColors();
  const readOptions = useMemo(() => ({ script }), [script]);
  const basmala = useVerse('1:1', readOptions);

  return (
    <View style={styles.heading}>
      <Text
        style={{
          fontFamily: arabicFontFamily(script),
          fontSize: 30,
          lineHeight: 56,
          color: colors.primary,
          textAlign: 'center',
        }}
        {...arabicTextFeatures}>
        {nameArabic}
      </Text>
      <Text variant="caption" style={styles.headingMeta}>
        {nameComplex} · {revelationPlace === 'madinah' ? 'Madinah' : 'Makkah'} · {versesCount}{' '}
        ayahs
      </Text>
      <OrnamentDivider />
      {showBismillah && basmala ? (
        <Text
          style={{
            fontFamily: arabicFontFamily(script),
            fontSize: Math.round(arabicSize * 0.85),
            lineHeight: Math.round(arabicSize * 2),
            color: colors.baseContent,
            textAlign: 'center',
          }}
          {...arabicTextFeatures}>
          {basmala.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centred: { alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.huge },
  heading: { paddingVertical: spacing.xl, gap: spacing.sm },
  headingMeta: { textAlign: 'center', opacity: 0.65 },
  headerButton: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
