import { Stack, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  usePlayback,
  usePlayheadMs,
  useSourceDurationMs,
  type PlaybackMode,
} from '@/audio/player';
import { PLAYBACK_SPEEDS, useAudioSettings, type RepeatMode } from '@/audio/preferences';
import { loadGaplessSurah } from '@/audio/surah-recitation';
import { Scrubber, clock } from '@/components/audio/scrubber';
import { Lattice } from '@/components/geometry/lattice';
import { StarBadge } from '@/components/geometry/star-badge';
import { ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { getChapter } from '@/quran/queries';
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
 * **Not here yet, and named rather than quietly missing:** the queue sheet, the
 * sleep timer, the text panel ("lyrics view"), and the reciter artwork set.
 * The artwork slot below draws the star-8 mark instead, which §6.9 calls the
 * baseline — "never block the feature on photos; the monogram set is the
 * baseline" — so this is the shipped fallback rather than a placeholder.
 */
export default function PlayerScreen() {
  const colors = useColors();
  const router = useRouter();
  const db = useQuranDb();
  const playback = usePlayback();
  const settings = useAudioSettings();
  const playheadMs = usePlayheadMs();
  const durationMs = useSourceDurationMs();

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
          The hero. §6.9 wants the reciter's image on the evergreen panel with
          the lattice behind it — "unmistakably Tasbihfy, not a generic music
          player". `Panel` is not used here because this one is square and
          centred rather than a content card, and the lattice wants the `edges`
          fade: the copy sits in the middle, so the pattern lives in the corners.
        */}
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

function repeatLabel(mode: RepeatMode): string {
  return mode === 'off' ? 'Repeat' : mode === 'verse' ? 'Ayah ↻' : 'Surah ↻';
}

function nextRepeat(mode: RepeatMode): RepeatMode {
  return mode === 'off' ? 'verse' : mode === 'verse' ? 'surah' : 'off';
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

function Chip({
  label,
  text,
  active,
  onPress,
}: {
  label: string;
  text: string;
  active: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: withAlpha(colors.baseContent, active ? 0.8 : 0.25),
          backgroundColor: pressed ? withAlpha(colors.baseContent, 0.08) : 'transparent',
        },
      ]}>
      <Text variant="caption" style={{ color: withAlpha(colors.baseContent, active ? 1 : 0.7) }}>
        {text}
      </Text>
    </Pressable>
  );
}

const HERO = 240;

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
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  readerLink: { alignItems: 'center', minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
});
