import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { usePlayback } from '@/audio/player';
import { useAudioSettings } from '@/audio/preferences';
import { downloadedSurahs } from '@/audio/files';
import { useReciters, type Reciter } from '@/audio/reciters';
import { collectionQueue, wholeSurahOf } from '@/audio/playlists';
import { AddToPlaylistSheet } from '@/components/audio/add-to-playlist';
import { clock } from '@/components/audio/scrubber';
import { StarBadge } from '@/components/geometry/star-badge';
import { ScreenHeader, ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { getChapters, getSurahTracks } from '@/quran/queries';
import type { Chapter } from '@/quran/types';
import type { Collection } from '@/user/collections';
import { useCollections } from '@/user/hooks';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/**
 * The Listen tab's home — browse (spec §6.9).
 *
 * §6.9 asks for "reciter picker (grid of reciter cards…), **then** that
 * reciter's 114 surahs as a track list". That reads as two screens, and it is
 * two screens once there are a dozen reciters — but a grid of one tile followed
 * by a push to see anything at all is a worse first run than the spec intends,
 * and §0 records that only Sudais is downloaded. So the picker is a **row**
 * above the list rather than a page before it: one reciter reads as a label,
 * thirteen read as a shelf you scroll, and the track list is on screen either
 * way. Nothing about this forecloses promoting it to its own screen later.
 *
 * Four things here are decisions rather than layout:
 *
 * - **A `FlatList`, not a `Screen`.** 114 rows inside a `ScrollView` virtualise
 *   nothing, and this tab mounts on every cold start along with the other four
 *   (§6.1) — so the header block rides in `ListHeaderComponent`.
 * - **Everything it draws is a synchronous corpus read** (§9): no skeletons for
 *   local content, and the only pending state that can exist here is a download.
 * - **Tapping a track plays it and stays.** The full player opens from the
 *   mini-player, which appears the moment anything plays. A modal leaping up on
 *   every tap would make browsing the list impossible.
 * - **Choosing a reciter does not start anything.** It sets the app-wide
 *   reciter (§6.12 learns it from what you play rather than asking at
 *   onboarding), which the reader uses too.
 *
 * **Collections sit above the track list.** §6.9's shipped sets and the user's
 * playlists are the same kind of object (§4.4), so they are one row of cards
 * rather than two sections — and they come first, because "put on Al-Mulk" is a
 * more common intent than "find surah 67".
 *
 * **The thirty juz are not among them.** They live in the corpus rather than in
 * the collections table, for the reason `src/user/collections.ts` gives.
 * Listing them here is a separate read and is not built yet.
 */
export default function ListenScreen() {
  const colors = useColors();
  const db = useQuranDb();
  const settings = useAudioSettings();
  const playback = usePlayback();
  const reciters = useReciters();

  const reciter = settings.reciter;
  const chapters = useMemo(() => getChapters(db), [db]);
  const collections = useCollections();
  /** The surah whose long-press sheet is open, or null. */
  const [adding, setAdding] = useState<Chapter | null>(null);

  const playCollection = (collection: Collection) => {
    if (!playback) return;
    // A collection that *is* one whole surah plays as one file; anything else
    // is an ayah queue, because mixed ranges cannot be surah files at all.
    // `src/audio/playlists.ts` carries the argument.
    const surah = wholeSurahOf(db, collection);
    if (surah !== null) {
      playback.playSurah(surah);
      return;
    }
    const queue = collectionQueue(db, collection);
    if (queue.length > 0) playback.playFrom(queue[0], queue);
  };

  // Durations for the gapless recording, where there is one. Keyed by surah so
  // the row read is a lookup rather than a scan of 114.
  const durations = useMemo(() => {
    if (!reciter?.hasSurahAudio) return new Map<number, number | null>();
    return new Map(
      getSurahTracks(db, reciter.id).map((track) => [track.surah, track.durationSeconds])
    );
  }, [db, reciter]);

  // What is on disk, read **once** rather than per row. A row that asked for
  // itself would be 114 directory listings every time this tab mounts, which it
  // does on every cold start (§6.1).
  const offline = useMemo(() => {
    if (!reciter) return new Set<number>();
    const counts = new Map(chapters.map((chapter) => [chapter.id, chapter.versesCount]));
    return downloadedSurahs(reciter, counts);
  }, [chapters, reciter]);

  if (!reciter) {
    return (
      <ScreenRoot>
        <View style={styles.empty}>
          <Text variant="body" style={styles.centred}>
            This build carries no recitations.
          </Text>
          <Text variant="caption" style={[styles.centred, styles.muted]}>
            Add a reciter to `data/sources/` and rebuild the database.
          </Text>
        </View>
      </ScreenRoot>
    );
  }

  return (
    <ScreenRoot>
      <FlatList
        data={chapters}
        keyExtractor={(chapter) => String(chapter.id)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title="Listen" subtitle={subtitleFor(reciter)} />
            <ReciterShelf
              reciters={reciters}
              activeKey={reciter.key}
              onPick={settings.setReciterKey}
            />
            <CollectionShelf collections={collections} onPlay={playCollection} />
          </View>
        }
        renderItem={({ item }) => (
          <TrackRow
            chapter={item}
            durationSeconds={durations.get(item.id) ?? null}
            downloaded={offline.has(item.id)}
            playing={playback?.current?.surah === item.id}
            onPress={() => playback?.playSurah(item.id)}
            onLongPress={() => setAdding(item)}
          />
        )}
        ItemSeparatorComponent={() => (
          <View style={[styles.separator, { backgroundColor: colors.base300 }]} />
        )}
      />

      {/*
        Adding a surah to a playlist is a long-press rather than a button on
        every row, for the same reason the reader's verse sheet is long-press
        only: a control beside all 114 rows would make the list a control panel.
      */}
      <AddToPlaylistSheet
        surah={adding?.id ?? null}
        surahName={adding?.nameSimple ?? ''}
        ayahCount={adding?.versesCount ?? 0}
        onClose={() => setAdding(null)}
      />
    </ScreenRoot>
  );
}

/**
 * The collections row — §6.9's shipped sets and the user's playlists together,
 * because §4.4 makes them one kind of object.
 *
 * **Tapping plays; the chevron opens.** A collection is something you put on,
 * so the card's own press is play and editing is one step further in. That is
 * the reverse of the track list, and only because a playlist, unlike a surah,
 * has an inside worth looking at.
 */
function CollectionShelf({
  collections,
  onPlay,
}: {
  collections: Collection[];
  onPlay: (collection: Collection) => void;
}) {
  const colors = useColors();
  if (collections.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text variant="heading">Collections</Text>
      <FlatList
        horizontal
        data={collections}
        keyExtractor={(collection) => collection.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.shelf}
        renderItem={({ item }) => (
          <View
            style={[
              styles.collection,
              { backgroundColor: colors.base200, borderColor: withAlpha(colors.baseContent, 0.1) },
            ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Play ${item.name}`}
              onPress={() => onPlay(item)}
              style={({ pressed }) => [styles.collectionBody, pressed && { opacity: 0.6 }]}>
              <Text variant="bodyStrong" numberOfLines={2}>
                {item.name}
              </Text>
              <Text variant="caption" style={styles.muted}>
                {occasionLabel(item)}
              </Text>
            </Pressable>

            <Link
              href={{ pathname: '/listen/[collection]', params: { collection: item.id } }}
              asChild
              push>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Open ${item.name}`}
                style={({ pressed }) => [styles.collectionOpen, pressed && { opacity: 0.5 }]}>
                <Text variant="caption" style={{ color: withAlpha(colors.baseContent, 0.6) }}>
                  ›
                </Text>
              </Pressable>
            </Link>
          </View>
        )}
      />
    </View>
  );
}

/**
 * §6.9's parentheticals are the reason a set exists — "(for Fridays)",
 * "(night)" — so they are shown rather than dropped. Everything else falls back
 * to its size, which is the next most useful thing to know before pressing play.
 */
function occasionLabel(collection: Collection): string {
  if (collection.occasion === 'friday') return 'For Fridays';
  if (collection.occasion === 'night') return 'For the night';
  const count = collection.items.length;
  return count === 1 ? '1 passage' : `${count} passages`;
}

/**
 * What this reciter can actually do, said plainly rather than implied by a
 * control that behaves differently (§9's calm and specific).
 */
function subtitleFor(reciter: Reciter): string {
  if (reciter.hasSurahAudio) return `${reciter.name} — whole surahs, gapless`;
  return `${reciter.name} — ayah by ayah`;
}

/**
 * The picker. Horizontal because the set is small and ordered by the manifest,
 * which is the order §6.9 wants the picker to show.
 *
 * Each card carries the name in **both** scripts, which §6.9 asks for by name,
 * and the star-8 frame stands in for the artwork that does not exist yet — the
 * monogram baseline, not a placeholder. A reciter with no gapless recording is
 * still offered: they play, with a seam between ayahs.
 */
function ReciterShelf({
  reciters,
  activeKey,
  onPick,
}: {
  reciters: Reciter[];
  activeKey: string;
  onPick: (key: string) => void;
}) {
  const colors = useColors();
  if (reciters.length <= 1) return null;

  return (
    <FlatList
      horizontal
      data={reciters}
      keyExtractor={(reciter) => reciter.key}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.shelf}
      renderItem={({ item }) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${item.name}${active ? ', selected' : ''}`}
            onPress={() => onPick(item.key)}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
            <StarBadge
              size={68}
              fill={active ? colors.primary : withAlpha(colors.baseContent, 0.08)}>
              <Text
                allowFontScaling={false}
                style={{
                  color: active ? colors.primaryContent : colors.baseContent,
                  fontFamily: fontFamily.naskh,
                  fontSize: 24,
                }}>
                {item.nameArabic.slice(0, 1)}
              </Text>
            </StarBadge>
            <Text
              variant="caption"
              numberOfLines={2}
              style={[styles.centred, !active && styles.muted]}>
              {item.name}
            </Text>
          </Pressable>
        );
      }}
    />
  );
}

/**
 * One surah.
 *
 * The offline flag is computed for the whole list at once and passed in, never
 * asked for per row — see the note above. It counts **files on disk** rather
 * than a record of what was downloaded, because a record can disagree with the
 * disk and the disk cannot disagree with itself.
 *
 * It counts *ayah* files, which is the only download shape §4.3 has: a gapless
 * surah is one file and `src/packs/` has nowhere to put it, so a gapless listen
 * streams whatever this says. That gap is real, and is recorded rather than
 * dressed up as a number that means something else.
 */
function TrackRow({
  chapter,
  durationSeconds,
  downloaded,
  playing,
  onPress,
  onLongPress,
}: {
  chapter: Chapter;
  durationSeconds: number | null;
  downloaded: boolean;
  playing: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const colors = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Play ${chapter.nameSimple}, ${chapter.versesCount} ayahs${
        downloaded ? ', downloaded' : ''
      }`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.base200 }]}>
      <StarBadge size={34} fill={playing ? colors.primary : withAlpha(colors.baseContent, 0.07)}>
        <Text
          allowFontScaling={false}
          style={{
            color: playing ? colors.primaryContent : colors.baseContent,
            fontSize: 12,
            fontFamily: fontFamily.medium,
          }}>
          {chapter.id}
        </Text>
      </StarBadge>

      <View style={styles.rowCopy}>
        <Text variant="bodyStrong" numberOfLines={1} color={playing ? 'primary' : 'baseContent'}>
          {chapter.nameSimple}
        </Text>
        <Text variant="caption" numberOfLines={1} style={styles.muted}>
          {chapter.versesCount} ayahs
          {durationSeconds ? ` · ${clock(durationSeconds * 1000)}` : ''}
        </Text>
      </View>

      {/* Both scripts, as the reader shows them — naskh, never the UI face. */}
      <Text
        allowFontScaling={false}
        style={[styles.rowArabic, { color: withAlpha(colors.baseContent, 0.8) }]}
        numberOfLines={1}>
        {chapter.nameArabic}
      </Text>

      {downloaded ? (
        <Text
          variant="caption"
          accessibilityElementsHidden
          style={{ color: colors.success }}>
          ↓
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: spacing.huge },
  header: { padding: spacing.lg, gap: spacing.lg },
  section: { gap: spacing.sm },
  shelf: { gap: spacing.md, paddingVertical: spacing.xs },
  collection: {
    width: 168,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  collectionBody: {
    flex: 1,
    gap: 2,
    padding: spacing.md,
    minHeight: MIN_TOUCH_TARGET + spacing.md,
  },
  collectionOpen: {
    width: MIN_TOUCH_TARGET - spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  card: { width: 84, alignItems: 'center', gap: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: MIN_TOUCH_TARGET + spacing.sm,
  },
  rowCopy: { flex: 1, gap: 2 },
  rowArabic: { fontFamily: fontFamily.naskh, fontSize: 17 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg + 34 + spacing.md },
  centred: { textAlign: 'center' },
  muted: { opacity: 0.7 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg },
});
