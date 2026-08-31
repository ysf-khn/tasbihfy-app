import { Canvas, Group, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {
  Easing,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { makeDiamondPath, makeStar8Path } from '@/components/geometry/paths';
import { useColors } from '@/theme/theme-provider';

/**
 * The confetti §6.3 asks for at 100%, made of the app's own marks — rub el hizb
 * stars and the ornament diamond, in the emerald, gold and evergreen of §5.1 —
 * rather than the generic coloured rectangles the word usually means. It is the
 * one moment the motion budget of §5.4 is spent on delight.
 *
 * It is also **the whole celebration**. Nothing is unlocked, no badge is
 * awarded, no total is announced: the user finished the count they set, and the
 * app says so and gets out of the way (§6.7).
 *
 * Under reduce-motion it renders nothing at all — a burst of particles has no
 * still equivalent worth substituting, and the completion is already stated in
 * words by the milestone line.
 */

/**
 * mulberry32 — a small, fast, decent-quality PRNG. Not for anything that needs
 * unpredictability; this needs the opposite, a scatter that is stable for a
 * given burst.
 */
function seeded(seed: number): () => number {
  let state = seed * 0x9e3779b9 + 0x6d2b79f5;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PARTICLE_COUNT = 28;
const DURATION_MS = 1600;
const SIZE_RANGE = [7, 15] as const;

type Particle = {
  x: number;
  /** Horizontal drift over the flight, in dp. */
  drift: number;
  fall: number;
  size: number;
  spin: number;
  delay: number;
  star: boolean;
  tone: number;
};

type CelebrationProps = {
  /**
   * Changes to start a burst. The count at completion, so a second completion
   * in the same sitting (a target reached, reset, and reached again) replays it.
   */
  trigger: number;
};

export function Celebration({ trigger }: CelebrationProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { width, height } = useWindowDimensions();

  const progress = useSharedValue(0);

  // Seeded on the count that completed, so the scatter differs between bursts
  // but a re-render redraws the *same* one. `Math.random()` here would be an
  // impure call during render and would reshuffle every particle mid-flight
  // whenever anything else on the screen changed.
  const particles = useMemo<Particle[]>(() => {
    const random = seeded(trigger);
    return Array.from({ length: PARTICLE_COUNT }, () => ({
      x: random() * width,
      drift: (random() - 0.5) * 120,
      fall: height * (0.7 + random() * 0.5),
      size: SIZE_RANGE[0] + random() * (SIZE_RANGE[1] - SIZE_RANGE[0]),
      spin: (random() - 0.5) * 720,
      delay: random() * 0.35,
      star: random() > 0.4,
      tone: Math.floor(random() * 3),
    }));
  }, [trigger, width, height]);

  useEffect(() => {
    if (trigger === 0 || reduceMotion) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration: DURATION_MS, easing: Easing.out(Easing.quad) });
  }, [trigger, reduceMotion, progress]);

  const shapes = useMemo(
    () => ({
      star: makeStar8Path(1),
      diamond: makeDiamondPath(1),
    }),
    []
  );

  const palette = [colors.primary, colors.secondary, colors.neutral];

  if (reduceMotion || trigger === 0) return null;

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      {particles.map((particle, index) => (
        <Piece
          key={`${trigger}-${index}`}
          particle={particle}
          progress={progress}
          path={particle.star ? shapes.star : shapes.diamond}
          color={palette[particle.tone]}
        />
      ))}
    </Canvas>
  );
}

function Piece({
  particle,
  progress,
  path,
  color,
}: {
  particle: Particle;
  progress: SharedValue<number>;
  path: SkPath;
  color: string;
}) {
  // The unit-sized path is scaled per particle, so all 28 share two Skia paths
  // instead of allocating one each.
  const scaled = useMemo(() => {
    const copy = Skia.Path.Make();
    copy.addPath(path, Skia.Matrix().scale(particle.size, particle.size));
    return copy;
  }, [path, particle.size]);

  const transform = useDerivedValue(() => {
    const t = Math.max(0, Math.min(1, (progress.value - particle.delay) / (1 - particle.delay)));
    return [
      { translateX: particle.x + particle.drift * t },
      { translateY: -particle.size + particle.fall * t },
      { rotate: (particle.spin * t * Math.PI) / 180 },
    ];
  });

  const opacity = useDerivedValue(() => {
    const t = Math.max(0, Math.min(1, (progress.value - particle.delay) / (1 - particle.delay)));
    // Fully opaque until the last third, then out — so the burst ends by
    // dissolving rather than by being cut off at the bottom of the screen.
    return t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
  });

  return (
    <Group transform={transform} opacity={opacity}>
      <Path path={scaled} color={color} />
    </Group>
  );
}
