import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  usePlayback,
  usePlayheadMs,
  useSourceDurationMs,
  type PlaybackMode,
} from '@/audio/player';
import {
  PLAYBACK_SPEEDS,
  nextRepeat,
  repeatLabel,
  useAudioSettings,
} from '@/audio/preferences';
import { loadGaplessSurah } from '@/audio/surah-recitation';
import { Chip } from '@/components/audio/chip';
import { QueueSheet } from '@/components/audio/queue-sheet';
import { Scrubber, clock } from '@/components/audio/scrubber';
import { SleepTimerChip, SleepTimerSheet } from '@/components/audio/sleep-timer';
import { TextPanel } from '@/components/audio/text-panel';
import { VerseActions } from '@/components/quran/verse-actions';
import { Lattice } from '@/components/geometry/lattice';
import { StarBadge } from '@/components/geometry/star-badge';
import { ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { useReadingSettings } from '@/quran/preferences';
import { getChapter } from '@/quran/queries';
import type { VerseContent } from '@/quran/types';
import { useUserDb } from '@/user/db';
import { useBookmarkedVerses } from '@/user/hooks';
import { toggleBookmark } from '@/user/quran';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/**
 * The full player (spec §6.9).
 *
 * **A root route, not a screen in the Listen tab.** It is reached from the
 * mini-player, which rides on every tab — so living inside Listen would mean
 * that tapping it while reading Al-Kahf threw you out of the Quran tab. That is
 * the same rule `NAVIGATION.md`'s first consequence states for the play button,
 * one step later: playback is above the tabs, and so is its screen. Being on
 * the root stack is also what lets it cover the tab bar, which is what a
 * now-playing surface does on both platforms.
 *
 * Three things here are decisions rather than layout:
 *
 * - **It suppresses the mini-player.** `ScreenRoot`'s `miniPlayer={false}` was
 *   added for exactly this screen; a bar at the bottom offering to open the
 *   player you are already looking at is a hall of mirrors.
 * - **The scrubber is drawn only in surah mode.** `PlaybackMode` is exposed
 *   because the UI legitimately differs: scrubbing a surah is meaningful and
 *   scrubbing one ayah of twelve seconds is not. In ayah mode the position row
 *   is the ayah counter alone.
 * - **The duration comes from the player, never from the database.** QUL's
 *   `duration` disagrees with its own timings on 7 of Sudais's 114 surahs, by
 *   two minutes on Al-Mu'minun. Fit for a track list; not for a bar someone
 *   drags.
 *
 * The queue sheet, the sleep timer and the text panel are each their own
 * component under `src/components/audio/`, and each carries its own argument;
 * this screen owns only which of them is open.
 *
 * **The reciter artwork is the monogram**, not a missing photograph: §6.9 rules
 * out shipping scraped portraits and says "never block the feature on photos;
 * the monogram set is the baseline". The slot below draws the star-8 mark with
 * the reciter's initial, which is that baseline rather than a placeholder.
 */
export default function PlayerScreen() {
  const colors = useColors();
  const router = useRouter();
  const db = useQuranDb();
  const playback = usePlayback();
  const settings = useAudioSettings();
  const playheadMs = usePlayheadMs();
  const durationMs = useSourceDurationMs();
  /** Which of the player's sheets is open. */
  const [sheet, setSheet] = useState<'none' | 'sleep' | 'queue'>('none');
  /** The ayah whose actions are open, from a long-press in the text panel. */
  const [selected, setSelected] = useState<VerseContent | null>(null);
  const userDb = useUserDb();
  const { translations } = useReadingSettings();
  const bookmarks = useBookmarkedVerses(
    useMemo(() => (selected ? [selected.verse.id] : []), [selected])
  );

  const current = playback?.current ?? null;
  const chapter = current ? getChapter(db, current.surah) : null;

  // The ayah windows, for the scrubber's ticks and the ayah counter's total.
  // A synchronous corpus read (§9), and only in the mode that can use it.
  const gapless =
    playback?.mode === 'surah' && current && settings.reciter
      ? loadGaplessSurah(db, settings.reciter, current.surah)
      : null;

  if (!playback || !current) {
    return (
      <ScreenRoot miniPlayer={false}>
        <Stack.Screen options={{ headerShown: true, title: 'Player' }} />
        <View style={styles.empty}>
          <Text variant="body" style={styles.centred}>
            Nothing is playing.
          </Text>
          <Text variant="caption" style={[styles.centred, styles.muted]}>
            Start a recitation from the reader or from Listen.
          </Text>
        </View>
      </ScreenRoot>
    );
  }

  const { playing, loading, error, mode, toggle, next, previous, seek, stop } = playback;
  const ayahCount = chapter?.versesCount ?? gapless?.ayahs.length ?? null;

  return (
    <ScreenRoot miniPlayer={false}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Now playing',
          headerTitleStyle: { fontFamily: fontFamily.semibold },
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {/*
          The hero, or the text panel in its place — §6.9's "toggle on the player
          flips the artwork area", which is why this is one slot rather than two
          stacked sections. The panel is given more height than the artwork: the
          artwork is square because a square is what a mark wants, and five lines
          of Arabic with a translation under them is not.

          The artwork itself: §6.9 wants the reciter's image on the evergreen
          panel with the lattice behind it — "unmistakably Tasbihfy, not a
          generic music player". `Panel` is not used here because this one is
          square and centred rather than a content card, and the lattice wants
          the `edges` fade: the copy sits in the middle, so the pattern lives in
          the corners.
        */}
        {settings.textPanel ? (
          <TextPanel height={TEXT_PANEL} onLongPressAyah={setSelected} />
        ) : (
          <View style={[styles.hero, { backgroundColor: colors.neutral }]}>
            <Lattice color={colors.neutralContent} fade="edges" />
            <StarBadge size={132} fill={withAlpha(colors.neutralContent, 0.12)}>
              <Text
                variant="display"
                style={{ color: colors.neutralContent, fontFamily: fontFamily.naskh }}>
                {settings.reciter?.nameArabic?.slice(0, 1) ?? '۞'}
              </Text>
            </StarBadge>
          </View>
        )}

        <View style={styles.titles}>
          {chapter ? (
            <Text
              style={[styles.arabic, { color: colors.baseContent }]}
              allowFontScaling={false}
              numberOfLines={1}>
              {chapter.nameArabic}
            </Text>
          ) : null}
          <Text variant="title" numberOfLines={1} style={styles.centred}>
            {chapter?.nameSimple ?? `Surah ${current.surah}`}
          </Text>
          <Text variant="body" numberOfLines={1} style={[styles.centred, styles.muted]}>
            {settings.reciter?.name ?? ''}
          </Text>
          <Text variant="caption" style={[styles.centred, styles.muted]}>
            {ayahCount ? `Ayah ${current.ayah} of ${ayahCount}` : `Ayah ${current.ayah}`}
          </Text>
        </View>

        {error ? (
          <Text variant="caption" style={[styles.centred, { color: colors.error }]}>
            {error}
          </Text>
        ) : null}

        {/*
          Surah mode gets the bar; ayah mode gets the clock alone. See the note
          at the top on why this branches rather than always drawing one.
        */}
        {mode === 'surah' ? (
          <Scrubber
            positionMs={playheadMs}
            durationMs={durationMs}
            ticksMs={gapless?.ayahs.map((window) => window.startMs) ?? []}
            onSeek={seek}
          />
        ) : (
          <Text variant="caption" style={[styles.centred, styles.muted]}>
            {clock(playheadMs)}
            {durationMs > 0 ? ` of ${clock(durationMs)}` : ''}
          </Text>
        )}

        <View style={styles.transport}>
          <Control label="Previous ayah" glyph="◀◀" onPress={previous} />
          <Control
            label={playing ? 'Pause' : 'Play'}
            glyph={loading ? '…' : playing ? '❙❙' : '▶'}
            onPress={toggle}
            primary
          />
          <Control label="Next ayah" glyph="▶▶" onPress={next} />
        </View>

        <View style={styles.chips}>
          <Chip
            label="Playback speed"
            text={`${settings.speed}×`}
            active={settings.speed !== 1}
            onPress={() => settings.setSpeedIndex((settings.speedIndex + 1) % PLAYBACK_SPEEDS.length)}
          />
          <Chip
            label={`Repeat ${settings.repeat}`}
            text={repeatLabel(settings.repeat)}
            active={settings.repeat !== 'off'}
            onPress={() => settings.setRepeat(nextRepeat(settings.repeat))}
          />
          <Chip
            label="Queue"
            text={playback.queueSurahs.length > 1 ? `Queue · ${playback.queueSurahs.length}` : 'Queue'}
            active={playback.queueSurahs.length > 1}
            onPress={() => setSheet('queue')}
          />
          <Chip
            label={settings.textPanel ? 'Show the artwork' : 'Show the text'}
            text={settings.textPanel ? 'Artwork' : 'Text'}
            active={settings.textPanel}
            onPress={() => settings.setTextPanel(!settings.textPanel)}
          />
          <SleepTimerChip onPress={() => setSheet('sleep')} />
          <Chip
            label="Stop playback"
            text="Stop"
            active={false}
            onPress={() => {
              stop();
              router.back();
            }}
          />
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open ${chapter?.nameSimple ?? 'this surah'} in the reader`}
          onPress={() => {
            router.back();
            router.navigate({
              pathname: '/quran/[surah]',
              params: { surah: String(current.surah), ayah: String(current.ayah) },
            });
          }}
          style={({ pressed }) => [styles.readerLink, pressed && { opacity: 0.6 }]}>
          <Text variant="label" color="primary">
            Open in the reader
          </Text>
        </Pressable>

        <ModeNote mode={mode} />
      </ScrollView>

      <SleepTimerSheet open={sheet === 'sleep'} onClose={() => setSheet('none')} />
      <QueueSheet open={sheet === 'queue'} onClose={() => setSheet('none')} />

      {/*
        §6.9's last bullet — "ayah long-press in the text panel: bookmark, share
        card, open in reader". It is the reader's own sheet rather than a second
        one: the actions are the same actions, and §6.4 already argued them out.
        "Play from here" restarts the surah at that ayah, which is the only
        reading of it that works in both modes.
      */}
      <VerseActions
        content={selected}
        translations={translations}
        bookmarked={selected ? bookmarks.has(selected.verse.id) : false}
        onClose={() => setSelected(null)}
        onPlay={() => {
          if (selected) playback.playSurah(selected.verse.surah, selected.verse.ayah);
          setSelected(null);
        }}
        onToggleBookmark={() => {
          if (selected) toggleBookmark(userDb, selected.verse);
        }}
      />
    </ScreenRoot>
  );
}

/**
 * Why there is no bar to drag, when there is no bar to drag.
 *
 * §9 asks for calm and specific over silent: a reciter QUL publishes only ayah
 * by ayah plays with a seam between ayahs and cannot be scrubbed, and that is a
 * property of the recording rather than a fault the user should wonder about.
 */
function ModeNote({ mode }: { mode: PlaybackMode }) {
  if (mode === 'surah') return null;
  return (
    <Text variant="caption" style={[styles.centred, styles.muted]}>
      This reciter is bundled ayah by ayah, so playback moves an ayah at a time.
    </Text>
  );
}

function Control({
  label,
  glyph,
  onPress,
  primary = false,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
  primary?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        primary ? styles.primaryControl : styles.control,
        primary && { backgroundColor: colors.primary },
        pressed && { opacity: 0.6 },
      ]}>
      <Text
        style={{
          color: primary ? colors.primaryContent : colors.baseContent,
          fontSize: primary ? 24 : 16,
        }}>
        {glyph}
      </Text>
    </Pressable>
  );
}

const HERO = 240;
/** Taller than the artwork, because five lines of Arabic are not a square. */
const TEXT_PANEL = 340;

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    gap: spacing.xl,
    paddingBottom: spacing.huge,
    alignItems: 'stretch',
  },
  hero: {
    height: HERO,
    borderRadius: radii.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titles: { gap: spacing.xs },
  arabic: { fontFamily: fontFamily.uthmani, fontSize: 30, lineHeight: 30 * 1.9, textAlign: 'center' },
  centred: { textAlign: 'center' },
  muted: { opacity: 0.7 },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl,
  },
  control: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryControl: {
    width: 72,
    height: 72,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  readerLink: { alignItems: 'center', minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
});
