import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { usePlayback } from '@/audio/player';
import { PLAYBACK_SPEEDS, useAudioSettings, type RepeatMode } from '@/audio/preferences';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';

/**
 * The reader's transport (spec §6.4's audio controls).
 *
 * **Not the mini-player.** §6.9's mini-player is the global surface, now settled
 * (`src/components/audio/mini-player.tsx`), and the reader does not get one:
 * §6.4's controls take over here, which is why the reader builds its own root
 * instead of going through `ScreenRoot`. This bar is the richer one — repeat,
 * speed, follow, word highlight — and the mini-player is the compact one.
 *
 * One divergence from §6.9 is deliberate and open: the spec hides the
 * mini-player in the reader only *for the surah currently playing*, so reading
 * one surah while another plays should show it. This bar shows regardless. It is
 * an M4 refinement, not a mechanism problem.
 *
 * It appears only once something is playing. A permanent transport on a reading
 * screen is a player with text beside it, which is the thing §6.9 keeps Listen
 * separate to avoid.
 */
export function ReaderAudioBar() {
  const colors = useColors();
  const playback = usePlayback();
  const settings = useAudioSettings();

  if (!playback?.current) return null;

  const { current, playing, loading, error, toggle, next, previous, stop } = playback;

  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: colors.neutral, borderColor: withAlpha(colors.neutralContent, 0.18) },
      ]}>
      <View style={styles.row}>
        <Control label="Previous ayah" glyph="◀◀" onPress={previous} />
        <Control
          label={playing ? 'Pause' : 'Play'}
          glyph={loading ? '…' : playing ? '❙❙' : '▶'}
          onPress={toggle}
          primary
        />
        <Control label="Next ayah" glyph="▶▶" onPress={next} />

        <View style={styles.copy}>
          <Text variant="bodyStrong" style={{ color: colors.neutralContent }} numberOfLines={1}>
            {current.surah}:{current.ayah}
          </Text>
          <Text
            variant="caption"
            numberOfLines={1}
            style={{ color: withAlpha(colors.neutralContent, 0.7) }}>
            {error ?? settings.reciter?.name ?? ''}
          </Text>
        </View>

        <Control label="Stop" glyph="✕" onPress={stop} />
      </View>

      <View style={styles.row}>
        <Toggle
          label={`Repeat ${settings.repeat}`}
          text={repeatLabel(settings.repeat)}
          active={settings.repeat !== 'off'}
          onPress={() => settings.setRepeat(nextRepeat(settings.repeat))}
        />
        <Toggle
          label="Playback speed"
          text={`${settings.speed}×`}
          active={settings.speed !== 1}
          onPress={() =>
            settings.setSpeedIndex((settings.speedIndex + 1) % PLAYBACK_SPEEDS.length)
          }
        />
        <Toggle
          label="Follow the recitation"
          text="Follow"
          active={settings.autoScroll}
          onPress={() => settings.setAutoScroll(!settings.autoScroll)}
        />
        <Toggle
          label="Highlight the word being recited"
          text="Words"
          active={settings.wordHighlight}
          onPress={() => settings.setWordHighlight(!settings.wordHighlight)}
        />
      </View>
    </View>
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
        styles.control,
        primary && { backgroundColor: colors.secondary },
        pressed && { opacity: 0.7 },
      ]}>
      <Text
        style={{
          color: primary ? colors.neutral : colors.neutralContent,
          fontSize: primary ? 15 : 12,
        }}>
        {glyph}
      </Text>
    </Pressable>
  );
}

function Toggle({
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
      accessibilityRole="switch"
      accessibilityState={{ checked: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: withAlpha(colors.neutralContent, active ? 0.9 : 0.28),
          backgroundColor: pressed ? withAlpha(colors.neutralContent, 0.12) : 'transparent',
        },
      ]}>
      <Text
        variant="caption"
        style={{ color: withAlpha(colors.neutralContent, active ? 1 : 0.65) }}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  copy: { flex: 1, paddingHorizontal: spacing.sm },
  control: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
