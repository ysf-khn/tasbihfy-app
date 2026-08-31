import { Stack } from 'expo-router';
import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { PRACTICE_LABEL, formatGoal, formatStreak, unitNoun } from '@/components/progress/copy';
import { KhatmaCard } from '@/components/progress/khatma';
import { LatticeYear } from '@/components/progress/lattice-year';
import { OrnamentDivider } from '@/components/geometry/ornaments';
import { ProgressRing } from '@/components/ui/progress-ring';
import { ScreenRoot } from '@/components/ui/screen';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';
import { setGoal } from '@/user/activity';
import { useUserDb } from '@/user/db';
import { useDayCompletions, useGoals, useStreaks, useTodayProgress } from '@/user/hooks';
import type { Goal } from '@/user/types';

/** A year of stars, seven to a column. */
const YEAR_DAYS = 364;

/**
 * Progress (spec §6.7), pushed from Home rather than given a tab — engagement
 * belongs on the dashboard, and five tabs is Android's ceiling (§6.1).
 *
 * What is on this screen is a record. What is deliberately **not** on it, and
 * never will be: points, levels, tiers, a leaderboard, and any total that
 * claims to measure reward — the hasanat counter above all, because turning ten
 * rewards per letter into a running total makes letters per minute the
 * optimisation target, which is the opposite of what a word-by-word reader with
 * four translations exists for.
 *
 * Streaks are shown as "best 40 · now 2", always both. There is no repair, and
 * there is nothing to repair with: a streak is derived from the ledger every
 * time it is read.
 *
 * Khatma landed with M3, when reading started writing to the ledger. Still to
 * come: the weekly reflection (M7) and plans (M6).
 */
export default function ProgressScreen() {
  const streaks = useStreaks();
  const progress = useTodayProgress();
  const goals = useGoals();
  const year = useDayCompletions(YEAR_DAYS);

  const trackedDays = year.filter((day) => day.completion > 0).length;

  return (
    // The native header carries the title and the back affordance, like the
    // reader's, so there is no second title block underneath it.
    <ScreenRoot>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Progress',
          headerTitleStyle: { fontFamily: fontFamily.semibold },
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <KhatmaCard />

        <Panel lattice="edges" style={styles.year} padded={false}>
          <Text variant="label" style={styles.yearLabel}>
            The last year
          </Text>
          <YearGrid days={year} />
          <Text variant="caption" style={[styles.muted, styles.yearLabel]}>
            {trackedDays} of the last {year.length} days
          </Text>
        </Panel>

        <View style={styles.section}>
          <Text variant="heading">Streaks</Text>
          <OrnamentDivider />
          {progress.length === 0 ? (
            <Text variant="caption" style={styles.muted}>
              Nothing is being tracked yet.
            </Text>
          ) : null}
          {progress.map((entry) => {
            const streak = streaks.get(entry.practice);
            return (
              <View key={entry.practice} style={styles.streakRow}>
                <ProgressRing size={40} strokeWidth={5} progress={entry.fraction} />
                <View style={styles.streakCopy}>
                  <Text variant="bodyStrong">{PRACTICE_LABEL[entry.practice]}</Text>
                  <Text variant="caption" style={styles.muted}>
                    {streak ? formatStreak(streak) : 'best 0 · now 0'}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.section}>
          <Text variant="heading">Daily intentions</Text>
          <OrnamentDivider />
          <Text variant="caption" style={styles.muted}>
            Small on purpose. A target you meet is worth more than one you admire.
          </Text>
          {goals.map((goal) => (
            <GoalStepper key={goal.practice} goal={goal} />
          ))}
        </View>
      </ScrollView>
    </ScreenRoot>
  );
}

/**
 * A year does not fit on a phone at a size where a star still looks like one,
 * so it scrolls — and it opens at the far end, because the day the user cares
 * about is today and today is the last column.
 *
 * The jump is one-shot: re-scrolling on every content change would drag the
 * grid back under the user's finger the moment a count landed.
 */
function YearGrid({ days }: { days: readonly { dayKey: string; completion: number }[] }) {
  const scroller = useRef<ScrollView>(null);
  const settled = useRef(false);

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.yearScroll}
      onContentSizeChange={() => {
        if (settled.current) return;
        settled.current = true;
        scroller.current?.scrollToEnd({ animated: false });
      }}>
      <LatticeYear days={days} />
    </ScrollView>
  );
}

/**
 * Adjusting a target by hand. The asymmetric adaptation of §6.7 moves it on the
 * user's behalf; this is how they overrule it, and it is the only place a
 * target can go up by more than a tenth at a time.
 */
function GoalStepper({ goal }: { goal: Goal }) {
  const db = useUserDb();
  const colors = useColors();
  const step = goal.unit === 'minutes' ? 1 : goal.practice === 'dhikr' ? 11 : 1;

  return (
    <View style={[styles.goalRow, { borderColor: colors.base300 }]}>
      <View style={styles.streakCopy}>
        <Text variant="bodyStrong">{PRACTICE_LABEL[goal.practice]}</Text>
        <Text variant="caption" style={styles.muted}>
          {formatGoal(goal)}
        </Text>
      </View>
      <StepButton
        label="−"
        onPress={() => setGoal(db, goal.practice, goal.target - step, goal.unit)}
      />
      <Text variant="bodyStrong" style={styles.goalValue}>
        {goal.target}
      </Text>
      <StepButton
        label="+"
        onPress={() => setGoal(db, goal.practice, goal.target + step, goal.unit)}
      />
      <Text variant="caption" style={[styles.muted, styles.goalUnit]}>
        {unitNoun(goal.practice, goal.unit, goal.target) || 'a day'}
      </Text>
    </View>
  );
}

function StepButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.step, { borderColor: colors.base300 }]}
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? 'Increase' : 'Decrease'}>
      <Text variant="heading" color="primary">
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.huge },
  muted: { opacity: 0.7 },
  year: { gap: spacing.md, paddingVertical: spacing.lg },
  yearLabel: { paddingHorizontal: spacing.lg },
  yearScroll: { paddingHorizontal: spacing.lg },
  section: { gap: spacing.sm },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  streakCopy: { flex: 1, gap: 2 },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  goalValue: { minWidth: 40, textAlign: 'center' },
  goalUnit: { minWidth: 56 },
  step: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
