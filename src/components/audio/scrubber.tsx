import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useCallback, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { runOnJS } from 'react-native-reanimated';

import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';

/**
 * The player's scrubber (spec §6.9).
 *
 * Built by hand because this repo has no slider and no linear progress bar —
 * `ProgressRing` is circular and is the counter's, and §5's rule is one ring,
 * not a second one. A community slider would also have to be talked out of its
 * own look; this is a track, a fill and a thumb, in tokens.
 *
 * **Ayah ticks are conditional, and that is the decision this file makes.**
 * §6.9 asks for "small tick marks **or** a 'previous/next ayah' pair" and
 * leaves the choice open. Both ship, because they answer different questions:
 * the pair is how you move, and the ticks are how you see where you are. But
 * 286 ticks on a 300 dp bar is a grey smear, so they are drawn only while they
 * stay legible — `MAX_TICKS` apart — and Al-Baqarah simply gets a plain bar.
 * Nothing is lost: the ayah counter above still says 45 of 286.
 *
 * **Dragging shows the drag, not the playhead.** While a finger is down the bar
 * follows the finger and `onSeek` fires on release, so the thumb never fights
 * the ten-times-a-second position updates coming the other way.
 */

/** Above this many ayahs the ticks stop being marks and start being texture. */
const MAX_TICKS = 40;
const TRACK_HEIGHT = 4;
const THUMB = 14;
/** The bar is thin; the touch target around it must not be (§5.4). */
const TOUCH_SLOP = 16;

export function Scrubber({
  positionMs,
  durationMs,
  /** Ayah boundaries in milliseconds, for the ticks. Empty in ayah mode. */
  ticksMs = [],
  onSeek,
}: {
  positionMs: number;
  durationMs: number;
  ticksMs?: readonly number[];
  onSeek: (ms: number) => void;
}) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const [dragMs, setDragMs] = useState<number | null>(null);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  }, []);

  // A duration of zero means the source has not loaded yet. Showing a full bar
  // then would be a lie, and dividing by it is worse.
  const total = durationMs > 0 ? durationMs : 0;
  const shown = dragMs ?? positionMs;
  const fraction = total > 0 ? Math.min(1, Math.max(0, shown / total)) : 0;

  const msAt = useCallback(
    (x: number) => (width > 0 && total > 0 ? Math.round((x / width) * total) : 0),
    [total, width]
  );

  const drag = useCallback((x: number) => setDragMs(msAt(x)), [msAt]);
  const release = useCallback(
    (x: number) => {
      if (total > 0) onSeek(msAt(x));
      setDragMs(null);
    },
    [msAt, onSeek, total]
  );

  // `enabled` rather than a null gesture, so the detector's identity is stable
  // across a load and the gesture is not rebuilt under the user's finger.
  const pan = Gesture.Pan()
    .enabled(total > 0 && width > 0)
    .minDistance(0)
    .onBegin((event) => runOnJS(drag)(event.x))
    .onUpdate((event) => runOnJS(drag)(event.x))
    .onEnd((event) => runOnJS(release)(event.x))
    .onFinalize((event) => runOnJS(release)(event.x));

  const remaining = Math.max(0, total - shown);

  return (
    <View style={styles.root}>
      <GestureDetector gesture={pan}>
        <View
          onLayout={onLayout}
          style={styles.touch}
          accessibilityRole="adjustable"
          accessibilityLabel="Playback position"
          accessibilityValue={{ text: `${clock(shown)} of ${clock(total)}` }}>
          <View style={[styles.track, { backgroundColor: withAlpha(colors.baseContent, 0.15) }]}>
            <View
              style={[
                styles.fill,
                { backgroundColor: colors.primary, width: `${fraction * 100}%` },
              ]}
            />

            {/* Ayah boundaries, where there are few enough to read. */}
            {ticksMs.length > 0 && ticksMs.length <= MAX_TICKS && total > 0
              ? ticksMs.map((ms) => (
                  <View
                    key={ms}
                    style={[
                      styles.tick,
                      {
                        backgroundColor: withAlpha(colors.baseContent, 0.45),
                        left: `${Math.min(100, (ms / total) * 100)}%`,
                      },
                    ]}
                  />
                ))
              : null}
          </View>

          <View
            style={[
              styles.thumb,
              {
                backgroundColor: colors.primary,
                borderColor: colors.base100,
                left: Math.max(0, fraction * width - THUMB / 2),
              },
            ]}
          />
        </View>
      </GestureDetector>

      <View style={styles.times}>
        <Text variant="caption" style={{ color: withAlpha(colors.baseContent, 0.7) }}>
          {clock(shown)}
        </Text>
        <Text variant="caption" style={{ color: withAlpha(colors.baseContent, 0.7) }}>
          −{clock(remaining)}
        </Text>
      </View>
    </View>
  );
}

/**
 * `m:ss`, and `h:mm:ss` once a surah runs past an hour — Al-Baqarah does, at
 * 99 minutes, so this is a real case rather than defensive rounding.
 */
export function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

const styles = StyleSheet.create({
  root: { gap: spacing.xs },
  touch: { height: TOUCH_SLOP * 2, justifyContent: 'center' },
  track: {
    height: TRACK_HEIGHT,
    borderRadius: radii.pill,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  fill: { height: TRACK_HEIGHT, borderRadius: radii.pill },
  tick: { position: 'absolute', width: 1, height: TRACK_HEIGHT },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: radii.pill,
    borderWidth: 2,
  },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
});
