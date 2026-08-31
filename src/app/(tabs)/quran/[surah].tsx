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

import { usePlayback, usePlayheadMs, type QueueItem } from '@/audio/player';
import { useAudioSettings } from '@/audio/preferences';
import { OrnamentDivider } from '@/components/geometry/ornaments';
import { ReaderAudioBar } from '@/components/quran/audio-bar';
import { AyahCard } from '@/components/quran/ayah-card';
import { MushafPageView } from '@/components/quran/mushaf-page';
import { VerseActions } from '@/components/quran/verse-actions';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { useDisplaySettings } from '@/quran/display';
import {
  useChapter,
  useMushafPage,
  useSurah,
  useVerse,
  useVersePages,
  useVersesByIds,
  useWords,
} from '@/quran/hooks';
import { useLayoutSettings } from '@/quran/layout';
import { readingPositionFor, useReadingPositionWriter } from '@/quran/position';
import { useReadingSettings } from '@/quran/preferences';
import { getSurah } from '@/quran/queries';
import { useReadingRecorder, type VisibleAyah } from '@/quran/reading';
import type { ArabicScript, VerseContent } from '@/quran/types';
import { useUserDb } from '@/user/db';
import { useBookmarkedVerses } from '@/user/hooks';
import { toggleBookmark } from '@/user/quran';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, fontFamily } from '@/theme/typography';

/** Stable identities, so a memoised read does not re-run on every render. */
const NO_VERSES: number[] = [];

/**
 * The reader (spec §6.4), in both of its views.
 *
 * **Page mode is a second view, not a second reader** (§6.11): same route, same
 * last-read pointer, same bookmarks, same playback engine, and switching lands
 * on the same ayah rather than at the top of the surah. That is why the mode is
 * a preference read here rather than a route pushed somewhere else.
 *
 * Four of the choices here are about the list rather than the text:
 *
 * - **Word-by-word only queries the ayahs on screen.** `getWords` is the one
 *   read whose cost scales with how much is asked for, so its contract is that
 *   callers pass the visible window. That is what `onViewableItemsChanged`
 *   feeds — and what the word-level audio highlight rides on, since the recited
 *   ayah is by definition on screen.
 * - **Reading is recorded from the same callback**, through a dwell, so that
 *   scrolling past forty ayahs records nothing (§6.7). While the player is
 *   reciting, the recorder stands down and the player claims those ayahs as
 *   `listen` — §4.4's `source` exists for exactly this.
 * - **Following the recitation moves only when the ayah does.** Auto-scroll
 *   that re-centres on every status update would fight anyone who scrolled away
 *   mid-ayah.
 * - **The native header is used rather than a drawn one**, for the back
 *   affordance, the swipe gesture and the collapsing title.
 */
export default function ReaderScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ surah: string; ayah?: string }>();
  const surah = Number(params.surah);
  const startAyah = Number(params.ayah) || undefined;

  const layout = useLayoutSettings();
  const chapter = useChapter(surah);

  return (
    <View collapsable={false} style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: chapter?.nameSimple ?? 'Not found',
          headerTitleStyle: { fontFamily: fontFamily.semibold },
          headerRight: chapter ? () => <ReaderHeaderActions /> : undefined,
        }}
      />
      {!chapter ? (
        <View style={styles.centred}>
          <Text variant="body">There is no surah {params.surah}.</Text>
        </View>
      ) : layout.mode === 'page' && layout.layout ? (
        <PageReader surah={surah} startAyah={startAyah} layoutId={layout.layout.id} pagesCount={layout.layout.pagesCount} />
      ) : (
        <TranslationReader surah={surah} startAyah={startAyah} />
      )}
      <ReaderAudioBar />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function ReaderHeaderActions() {
  const layout = useLayoutSettings();

  return (
    <View style={styles.headerActions}>
      {/*
        The mode toggle is hidden rather than disabled when no layout is
        bundled (§6.11 stage 1 is one downloaded file): an inert control is a
        worse answer than no control.
      */}
      {layout.canReadPages ? (
        <HeaderButton
          label={layout.mode === 'page' ? 'Switch to the translation view' : 'Switch to page mode'}
          text={layout.mode === 'page' ? 'Text' : 'Page'}
          onPress={() => layout.setMode(layout.mode === 'page' ? 'translation' : 'page')}
        />
      ) : null}
      <HeaderLink label="Jump to a juz, hizb or page" text="⤒" href="/quran/jump" />
      <HeaderLink label="Reading settings" text="Aa" href="/quran/display" />
    </View>
  );
}

function HeaderButton({
  label,
  text,
  onPress,
}: {
  label: string;
  text: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.headerButton}>
      <Text style={{ fontFamily: fontFamily.semibold, fontSize: 14, color: colors.primary }}>
        {text}
      </Text>
    </Pressable>
  );
}

function HeaderLink({ label, text, href }: { label: string; text: string; href: string }) {
  const colors = useColors();
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.headerButton}>
        <Text style={{ fontFamily: fontFamily.semibold, fontSize: 16, color: colors.primary }}>
          {text}
        </Text>
      </Pressable>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// The translation view
// ---------------------------------------------------------------------------

function TranslationReader({ surah, startAyah }: { surah: number; startAyah?: number }) {
  const { width } = useWindowDimensions();
  const userDb = useUserDb();

  const { script, translations, translationIds } = useReadingSettings();
  const display = useDisplaySettings();
  const layout = useLayoutSettings();
  const audio = useAudioSettings();
  const playback = usePlayback();
  const playhead = usePlayheadMs();
  const writePosition = useReadingPositionWriter();

  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );
  const verses = useSurah(surah, readOptions);

  const [visibleIds, setVisibleIds] = useState<number[]>(NO_VERSES);
  const [selected, setSelected] = useState<VerseContent | null>(null);

  const recitingAyah = playback?.current?.surah === surah ? playback.current.ayah : null;
  const recitingHere = recitingAyah !== null;

  // Words are fetched for the visible window when word-by-word is on, and also
  // whenever the recited ayah is on screen — the highlight addresses one word
  // at a time and has nowhere else to get them from.
  const wantWords = display.showWordByWord || (recitingHere && (playback?.playing ?? false));
  const words = useWords(wantWords ? visibleIds : NO_VERSES, script);

  const pages = useVersePages(layout.layout?.id ?? null, visibleIds);
  const bookmarks = useBookmarkedVerses(visibleIds);

  const recorder = useReadingRecorder({
    surah,
    layoutId: layout.layout?.id ?? null,
    // The player claims what it recites (§4.4). Reading anywhere else in the
    // mushaf while it plays is still reading.
    enabled: !(recitingHere && (playback?.playing ?? false)),
  });

  const listRef = useRef<FlatList<VerseContent>>(null);

  // FlatList treats a changed `onViewableItemsChanged` as an error, so the
  // handler has to be stable and reaches its collaborators through refs.
  const positionRef = useRef(writePosition);
  const visibleRef = useRef(recorder.onVisible);
  useEffect(() => {
    positionRef.current = writePosition;
    visibleRef.current = recorder.onVisible;
  }, [recorder.onVisible, writePosition]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<VerseContent>[] }) => {
      const visible = viewableItems.map((token) => token.item).filter(Boolean);
      if (visible.length === 0) return;

      const top = visible[0].verse;
      positionRef.current(top.surah, top.ayah);
      visibleRef.current(
        visible.map<VisibleAyah>((content) => ({
          verseId: content.verse.id,
          ayah: content.verse.ayah,
        }))
      );
      setVisibleIds((current) => {
        const next = visible.map((content) => content.verse.id);
        const same = current.length === next.length && current.every((id, i) => id === next[i]);
        return same ? current : next;
      });
    },
    []
  );

  const scrollToAyah = useCallback((ayah: number, animated: boolean, viewPosition?: number) => {
    listRef.current?.scrollToIndex({ index: ayah - 1, animated, viewPosition });
  }, []);

  // Open where this surah was left, or at the ayah a jump asked for. Restored
  // once per surah, and never against the user: by the time they have scrolled,
  // the guard has long since flipped.
  const restored = useRef(0);
  useEffect(() => {
    if (restored.current === surah || verses.length === 0) return;
    restored.current = surah;

    const ayah = startAyah ?? readingPositionFor(userDb, surah);
    if (ayah <= 1) return;
    scrollToAyah(ayah, false);
  }, [scrollToAyah, startAyah, surah, userDb, verses.length]);

  // Follow the recitation (§6.4's auto-scroll), on the ayah changing and not on
  // every status update.
  const followed = useRef(0);
  useEffect(() => {
    if (recitingAyah === null || !audio.autoScroll) return;
    if (followed.current === recitingAyah) return;
    followed.current = recitingAyah;
    scrollToAyah(recitingAyah, true, 0.3);
  }, [audio.autoScroll, recitingAyah, scrollToAyah]);

  const queue = useMemo<QueueItem[]>(
    () =>
      verses.map((content) => ({
        verseId: content.verse.id,
        surah: content.verse.surah,
        ayah: content.verse.ayah,
      })),
    [verses]
  );

  const highlightWord = recitingHere && playback ? playback.wordPositionAt(playhead) : null;

  return (
    <>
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
          setTimeout(() => listRef.current?.scrollToIndex({ index, animated: false }), 120);
        }}
        ListHeaderComponent={
          <SurahHeading surah={surah} script={script} arabicSize={display.arabicSize} />
        }
        renderItem={({ item }) => {
          const isReciting = recitingAyah === item.verse.ayah;
          return (
            <AyahCard
              content={item}
              script={script}
              translations={translations}
              display={display}
              words={words.get(item.verse.id)}
              width={width}
              bookmarked={bookmarks.has(item.verse.id)}
              reciting={isReciting}
              highlightWord={isReciting ? highlightWord : null}
              page={pages.get(item.verse.id) ?? null}
              onLongPress={() => setSelected(item)}
            />
          );
        }}
      />

      <VerseActions
        content={selected}
        translations={translations}
        bookmarked={selected ? bookmarks.has(selected.verse.id) : false}
        onClose={() => setSelected(null)}
        onPlay={() => {
          if (!selected) return;
          playback?.playFrom(
            { verseId: selected.verse.id, surah: selected.verse.surah, ayah: selected.verse.ayah },
            queue
          );
          setSelected(null);
        }}
        onToggleBookmark={() => {
          if (selected) toggleBookmark(userDb, selected.verse);
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Page mode (§6.11)
// ---------------------------------------------------------------------------

function PageReader({
  surah,
  startAyah,
  layoutId,
  pagesCount,
}: {
  surah: number;
  startAyah?: number;
  layoutId: number;
  pagesCount: number;
}) {
  const { width } = useWindowDimensions();
  const quranDb = useQuranDb();
  const userDb = useUserDb();
  const { script, translations, translationIds } = useReadingSettings();
  const playback = usePlayback();
  const writePosition = useReadingPositionWriter();

  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );

  // Where the pager opens: the page holding the ayah this surah was left at, so
  // switching modes lands on the same ayah (§6.11). Read once per surah — the
  // position moves as the user pages, and re-reading it would fight them.
  const openingKey = useMemo(
    () => `${surah}:${startAyah ?? readingPositionFor(userDb, surah)}`,
    [startAyah, surah, userDb]
  );
  const openingVerse = useVerse(openingKey, readOptions);
  const openingIds = useMemo(
    () => (openingVerse ? [openingVerse.verse.id] : NO_VERSES),
    [openingVerse]
  );
  const openingPage = useVersePages(layoutId, openingIds).get(openingVerse?.verse.id ?? -1) ?? 1;

  const [page, setPage] = useState(openingPage);
  const pageContent = useMushafPage(layoutId, page);
  const pageVerseIds = useMemo(() => pageContent?.verseIds ?? NO_VERSES, [pageContent]);
  const pageVerses = useVersesByIds(pageVerseIds, readOptions);

  const [selectedVerseId, setSelectedVerseId] = useState<number | null>(null);
  const selectedIds = useMemo(
    () => (selectedVerseId ? [selectedVerseId] : NO_VERSES),
    [selectedVerseId]
  );
  const selected = useVersesByIds(selectedIds, readOptions)[0] ?? null;
  const bookmarks = useBookmarkedVerses(selectedIds);

  const recorder = useReadingRecorder({
    surah,
    layoutId,
    enabled: !(playback?.playing ?? false),
  });

  // A page turn is the whole viewability signal in this mode: every ayah on the
  // page is on screen, and it stays on screen until the page turns.
  const reportVisible = recorder.onVisible;
  useEffect(() => {
    if (pageVerses.length === 0) return;
    reportVisible(
      pageVerses.map<VisibleAyah>((content) => ({
        verseId: content.verse.id,
        ayah: content.verse.ayah,
      }))
    );
    const first = pageVerses[0].verse;
    writePosition(first.surah, first.ayah);
  }, [pageVerses, reportVisible, writePosition]);

  const pageNumbers = useMemo(
    () => Array.from({ length: pagesCount }, (_, index) => index + 1),
    [pagesCount]
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<number>[] }) => {
      const visible = viewableItems[0]?.item;
      if (typeof visible === 'number') setPage(visible);
    },
    []
  );

  return (
    <>
      <FlatList
        data={pageNumbers}
        keyExtractor={(item) => String(item)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        // Right to left, as the physical mushaf turns (§6.11): `inverted` on a
        // horizontal list is what makes a swipe *left* advance the page.
        inverted
        initialScrollIndex={openingPage - 1}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        onViewableItemsChanged={onViewableItemsChanged}
        windowSize={3}
        renderItem={({ item }) => (
          <PageSlide
            page={item}
            layoutId={layoutId}
            script={script}
            onSelectVerse={setSelectedVerseId}
          />
        )}
      />

      <VerseActions
        content={selected}
        translations={translations}
        bookmarked={selectedVerseId ? bookmarks.has(selectedVerseId) : false}
        onClose={() => setSelectedVerseId(null)}
        onPlay={() => {
          if (!selected) return;
          // A page can span two surahs, so the queue is built from the surah
          // the *selected* ayah belongs to rather than the route's.
          const queue = getSurah(quranDb, selected.verse.surah, { script }).map<QueueItem>(
            (content) => ({
              verseId: content.verse.id,
              surah: content.verse.surah,
              ayah: content.verse.ayah,
            })
          );
          playback?.playFrom(
            { verseId: selected.verse.id, surah: selected.verse.surah, ayah: selected.verse.ayah },
            queue
          );
          setSelectedVerseId(null);
        }}
        onToggleBookmark={() => {
          if (selected) toggleBookmark(userDb, selected.verse);
        }}
      />
    </>
  );
}

/**
 * One page in the pager.
 *
 * The page read happens here rather than in the parent so a page costs its own
 * query as it scrolls into the window, instead of the parent querying 604 of
 * them to render one.
 */
function PageSlide({
  page,
  layoutId,
  script,
  onSelectVerse,
}: {
  page: number;
  layoutId: number;
  script: ArabicScript;
  onSelectVerse: (verseId: number) => void;
}) {
  const content = useMushafPage(layoutId, page);
  if (!content) return null;
  return <MushafPageView page={content} script={script} onSelectVerse={onSelectVerse} />;
}

// ---------------------------------------------------------------------------
// The surah heading
// ---------------------------------------------------------------------------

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
  surah,
  script,
  arabicSize,
}: {
  surah: number;
  script: ArabicScript;
  arabicSize: number;
}) {
  const colors = useColors();
  const chapter = useChapter(surah);
  const readOptions = useMemo(() => ({ script }), [script]);
  const basmala = useVerse('1:1', readOptions);

  if (!chapter) return null;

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
        {chapter.nameArabic}
      </Text>
      <Text variant="caption" style={styles.headingMeta}>
        {chapter.nameComplex ?? chapter.nameSimple} ·{' '}
        {chapter.revelationPlace === 'madinah' ? 'Madinah' : 'Makkah'} · {chapter.versesCount} ayahs
      </Text>
      <OrnamentDivider />
      {chapter.bismillahPre && basmala ? (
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
  centred: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.huge },
  heading: { paddingVertical: spacing.xl, gap: spacing.sm },
  headingMeta: { textAlign: 'center', opacity: 0.65 },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerButton: {
    minWidth: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
