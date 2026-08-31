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
 * Circular progress, drawn in the app's own geometry rather than imported as a
 * generic ring (spec §5.3).
 *
 * Two surfaces use it: the counter (§6.3), where it is the screen, and Home
 * (§6.2), where it is the day. One implementation rather than two, because they
 * differ only in size and in whether the star rides the arc.
 *
 * Three things it does on purpose:
 *
 * - **The arc starts at twelve o'clock, and with `marker` the star-8 rides its
 *   leading end.** The mark is the identity of §5.3 doing the work a moving dot
 *   would otherwise do, and it gives the eye something to track at counts where
 *   a few degrees of arc are imperceptible. Home's rings are small enough that
 *   a marker would be noise, so they leave it off.
 * - **It is one Skia canvas driven by one shared value.** A counter tap is the
 *   busiest moment in the app — a database write, a haptic, and this — so the
 *   animation runs on the UI thread and the JS thread does not redraw the ring.
 * - **`motion.tap` is near-critically damped** (§5.4). Progress that overshoots
 *   and settles reads as imprecise; `motion.celebrate`'s overshoot belongs to
 *   the celebration.
 *
 * Reduce-motion moves the arc instantly rather than removing it: the arc is
 * information, and only its travel is decoration.
 */

/** Where the arc begins, in degrees clockwise from three o'clock. */
const START_ANGLE = -90;
const MARKER_SIZE = 18;

type ProgressRingProps = {
  size: number;
  /** 0–1. Values outside are clamped. */
  progress: number;
  strokeWidth?: number;
  /** Ride the star-8 on the arc's leading end. */
  marker?: boolean;
  /** Defaults to the emerald primary. */
  color?: string;
  children?: ReactNode;
};

export function ProgressRing({
  size,
  progress,
  strokeWidth = 12,
  marker = false,
  color,
  children,
}: ProgressRingProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const target = Math.max(0, Math.min(1, progress));

  const markerSize = marker ? MARKER_SIZE : 0;
  const inset = strokeWidth / 2 + markerSize / 2;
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

  const animated = useSharedValue(target);
  useEffect(() => {
    animated.value = reduceMotion ? target : withSpring(target, motion.tap);
  }, [animated, target, reduceMotion]);

  // Skia reads these on the UI thread, so the arc and its marker move together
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
          strokeWidth={strokeWidth}
          color={withAlpha(colors.baseContent, 0.1)}
        />
        <Path
          path={ring}
          style="stroke"
          strokeWidth={strokeWidth}
          strokeCap="round"
          start={0}
          end={end}
          color={color ?? colors.primary}
        />
        {marker ? (
          <Group transform={markerTransform}>
            <Path path={star} color={colors.secondary} />
          </Group>
        ) : null}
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
