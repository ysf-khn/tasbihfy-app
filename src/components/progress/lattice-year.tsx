import { Canvas, Group, Path } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { makeStar8Path } from '@/components/geometry/paths';
import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { spacing } from '@/theme/tokens';
import type { DayKey } from '@/user/day';

/**
 * The lattice year (spec §6.7).
 *
 * The heat view this section always wanted, drawn in the app's own geometry
 * rather than as generic squares: **one rub el hizb star per day, filled to
 * that day's completion.** `lattice.tsx` already tiles the stars edge to edge,
 * so this is the identity of §5.3 doing work no badge can — and it is the whole
 * of what a year of practice is allowed to look like, because a grid of facts
 * is not a score.
 *
 * Two views over the same data: `LatticeYear` on Progress, `LatticeStrip` on
 * Home. Both draw **one canvas** — a year is 364 paths, which Skia puts down in
 * a single pass, while 364 views would not survive a screen that mounts at
 * every cold start. `fillFor` is the rule they share.
 */

/**
 * Star plus gap. Fixed rather than fitted to the screen: a year is 52 columns,
 * and dividing a phone's width by 52 gives a 3 dp cell, at which the stars stop
 * reading as stars and start reading as dots. So the grid keeps a legible star
 * and is **scrolled** instead — see `LatticeYear`'s note.
 */
const DEFAULT_CELL = 13;

/**
 * Opacity, not colour. A ramp through hues would rank the days against each
 * other, and §6.7 does not grade the difference between one kind of day and
 * another. A day at zero is a faint outline rather than a blank, because
 * absence is allowed to be visible but never accusing.
 */
function fillFor(primary: string, base: string, completion: number): string {
  return completion > 0
    ? withAlpha(primary, 0.25 + completion * 0.75)
    : withAlpha(base, 0.08);
}

type LatticeYearProps = {
  days: readonly { dayKey: DayKey; completion: number }[];
  /** Rows, top to bottom. Seven is a week per column. */
  rows?: number;
  /** Gap between stars, in dp. */
  gap?: number;
  cell?: number;
};

/**
 * The grid is **wider than the screen and expects to be scrolled** — the caller
 * puts it in a horizontal `ScrollView` and starts at the far end, where today
 * is. Shrinking a year to fit instead would trade the shape that makes this the
 * app's own view for a row of indistinguishable dots.
 */
export function LatticeYear({ days, rows = 7, gap = 3, cell = DEFAULT_CELL }: LatticeYearProps) {
  const colors = useColors();

  const columns = Math.max(1, Math.ceil(days.length / rows));
  const starSize = cell - gap;
  const height = rows * cell - gap;

  // One path, scaled once, reused for every day. The alternative — a path per
  // star — allocates 365 Skia objects to draw the same shape.
  const star = useMemo(() => makeStar8Path(starSize), [starSize]);

  /**
   * Column-major, so a column is a week and the grid reads downward the way a
   * calendar does. `days` arrives oldest first, so time runs left to right.
   */
  const placed = useMemo(
    () =>
      days.map((day, index) => ({
        ...day,
        x: Math.floor(index / rows) * cell,
        y: (index % rows) * cell,
      })),
    [days, rows, cell]
  );

  return (
    <View>
      <Canvas style={{ width: columns * cell - gap, height }}>
        {placed.map((day) => (
          <Group key={day.dayKey} transform={[{ translateX: day.x }, { translateY: day.y }]}>
            <Path path={star} color={fillFor(colors.primary, colors.baseContent, day.completion)} />
          </Group>
        ))}
      </Canvas>
    </View>
  );
}

/**
 * The strip on Home: the last fortnight in one row.
 *
 * Two weeks rather than a year because Home is a dashboard, not an archive —
 * the year lives on Progress. A fortnight is long enough to show a rhythm and
 * short enough that every star is big enough to read without scrolling.
 *
 * **One canvas, like the year.** Home mounts on every cold start along with the
 * other four tabs (§6.1), so fourteen Skia canvases here would be fourteen paid
 * for at launch by everyone, including the people who never look at the strip.
 * The cell is computed from the window rather than measured, so the first frame
 * is already correct — Home renders with no skeleton and no layout pass (§9).
 */
export function LatticeStrip({
  days,
  /** Horizontal space the strip's container has already taken. */
  inset = 0,
}: {
  days: readonly { dayKey: DayKey; completion: number }[];
  inset?: number;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();

  const gap = 6;
  const cell = Math.max(MIN_STRIP_CELL, Math.floor((width - inset) / Math.max(1, days.length)));
  const starSize = cell - gap;
  const star = useMemo(() => makeStar8Path(starSize), [starSize]);

  return (
    <View style={styles.strip}>
      <Canvas style={{ width: cell * days.length - gap, height: starSize }}>
        {days.map((day, index) => (
          <Group key={day.dayKey} transform={[{ translateX: index * cell }]}>
            <Path path={star} color={fillFor(colors.primary, colors.baseContent, day.completion)} />
          </Group>
        ))}
      </Canvas>
      {/* Only the ends are labelled: fourteen dates under fourteen stars is a
          table, and this is meant to be read at a glance. */}
      <View style={styles.stripLabels}>
        <Text variant="caption" style={styles.stripLabel}>
          {dayOfMonth(days[0]?.dayKey)}
        </Text>
        <Text variant="caption" style={styles.stripLabel}>
          {dayOfMonth(days[days.length - 1]?.dayKey)}
        </Text>
      </View>
    </View>
  );
}

function dayOfMonth(dayKey: DayKey | undefined): string {
  return dayKey ? String(Number(dayKey.slice(8, 10))) : '';
}

const MIN_STRIP_CELL = 16;

const styles = StyleSheet.create({
  strip: { gap: spacing.xs },
  stripLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  stripLabel: { opacity: 0.5 },
});

