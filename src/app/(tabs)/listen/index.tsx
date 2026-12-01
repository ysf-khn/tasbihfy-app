import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { usePlayback } from '@/audio/player';
import { useAudioSettings } from '@/audio/preferences';
import { downloadedSurahs } from '@/audio/files';
import { useReciters, type Reciter } from '@/audio/reciters';
import { clock } from '@/components/audio/scrubber';
import { StarBadge } from '@/components/geometry/star-badge';
import { ScreenHeader, ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { getChapters, getSurahTracks } from '@/quran/queries';
import type { Chapter } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, spacing } from '@/theme/tokens';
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
 * **Not built yet, and named rather than quietly missing:** the built-in
 * collections (Juz 'Amma, Al-Kahf, Al-Mulk & As-Sajdah, Ayatul Kursi) and
 * custom playlists. Those are not a screen, they are a data model — §4.4 has no
 * playlists table, §7.3's sync list does not mention them, and §6.7's plans
 * (M6) need the collections to be objects a plan can point at rather than rows
 * hardcoded here. That schema is worth deciding deliberately.
 */
export default function ListenScreen() {
  const colors = useColors();
  const db = useQuranDb();
  const settings = useAudioSettings();
  const playback = usePlayback();
  const reciters = useReciters();

  const reciter = settings.reciter;
  const chapters = useMemo(() => getChapters(db), [db]);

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
          </View>
        }
        renderItem={({ item }) => (
          <TrackRow
            chapter={item}
            durationSeconds={durations.get(item.id) ?? null}
            downloaded={offline.has(item.id)}
            playing={playback?.current?.surah === item.id}
            onPress={() => playback?.playSurah(item.id)}
          />
        )}
        ItemSeparatorComponent={() => (
          <View style={[styles.separator, { backgroundColor: colors.base300 }]} />
        )}
      />
    </ScreenRoot>
  );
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
}: {
  chapter: Chapter;
  durationSeconds: number | null;
  downloaded: boolean;
  playing: boolean;
  onPress: () => void;
}) {
  const colors = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Play ${chapter.nameSimple}, ${chapter.versesCount} ayahs${
        downloaded ? ', downloaded' : ''
      }`}
      onPress={onPress}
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
  shelf: { gap: spacing.md, paddingVertical: spacing.xs },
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
