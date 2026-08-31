import { Canvas, Group, Path, Skia } from '@shopify/react-native-skia';
import { useEffect, useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { makeStar8Path } from '@/components/geometry/paths';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { motion } from '@/theme/tokens';

/**
 * The counter's circular progress (spec §6.3), drawn in the app's own geometry
 * rather than as a generic progress ring (§5.3).
 *
 * Three things it does on purpose:
 *
 * - **The arc starts at twelve o'clock and the star-8 rides its leading end.**
 *   The mark is the identity of §5.3 doing the work a moving dot would
 *   otherwise do, and it gives the eye something to track at counts where a few
 *   degrees of arc are imperceptible.
 * - **The whole thing is one Skia canvas driven by one shared value.** A tap is
 *   the busiest moment in the app — a database write, a haptic, and this — so
 *   the animation runs on the UI thread and the JS thread does not redraw the
 *   ring at all.
 * - **`motion.tap` is near-critically damped** (§5.4). A counter that overshoots
 *   and settles reads as imprecise; the celebration is where the overshoot in
 *   `motion.celebrate` belongs.
 *
 * Reduce-motion is honoured by moving the arc instantly rather than by removing
 * the progress, which is information, not decoration.
 */

/** Where the arc begins, in degrees clockwise from three o'clock. */
const START_ANGLE = -90;
const STROKE_WIDTH = 12;
const MARKER_SIZE = 18;

type CounterRingProps = {
  size: number;
  /** 0–1, already clamped by the caller. */
  progress: number;
  /** The count, target and anything else that belongs at the centre. */
  children?: ReactNode;
};

export function CounterRing({ size, progress, children }: CounterRingProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();

  const inset = STROKE_WIDTH / 2 + MARKER_SIZE / 2;
  const radius = size / 2 - inset;

  const ring = useMemo(() => {
    const path = Skia.Path.Make();
    path.addArc(
      { x: inset, y: inset, width: size - inset * 2, height: size - inset * 2 },
      START_ANGLE,
      360
    );
    return path;
  }, [size, inset]);

  const star = useMemo(() => makeStar8Path(MARKER_SIZE), []);

  const animated = useSharedValue(progress);
  useEffect(() => {
    animated.value = reduceMotion ? progress : withSpring(progress, motion.tap);
  }, [animated, progress, reduceMotion]);

  // Skia reads these on the UI thread, so the ring and its marker move together
  // without a single re-render.
  const end = useDerivedValue(() => Math.max(0.0001, animated.value));
  const markerTransform = useDerivedValue(() => {
    const angle = ((START_ANGLE + 360 * animated.value) * Math.PI) / 180;
    return [
      { translateX: size / 2 + radius * Math.cos(angle) - MARKER_SIZE / 2 },
      { translateY: size / 2 + radius * Math.sin(angle) - MARKER_SIZE / 2 },
    ];
  });

  return (
    <View style={{ width: size, height: size }}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Path
          path={ring}
          style="stroke"
          strokeWidth={STROKE_WIDTH}
          color={withAlpha(colors.baseContent, 0.1)}
        />
        <Path
          path={ring}
          style="stroke"
          strokeWidth={STROKE_WIDTH}
          strokeCap="round"
          start={0}
          end={end}
          color={colors.primary}
        />
        <Group transform={markerTransform}>
          <Path path={star} color={colors.secondary} />
        </Group>
      </Canvas>
      <View style={styles.centre} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
