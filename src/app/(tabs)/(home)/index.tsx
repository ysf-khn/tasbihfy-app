import { Link } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LatticeStrip } from '@/components/progress/lattice-year';
import { PRACTICE_LABEL, formatProgress, formatStreak } from '@/components/progress/copy';
import { Placeholder } from '@/components/ui/placeholder';
import { ProgressRing } from '@/components/ui/progress-ring';
import { Screen } from '@/components/ui/screen';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { lastDhikrId } from '@/dhikr/preferences';
import { useChapter } from '@/quran/hooks';
import { useLastRead } from '@/quran/position';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import { textVariants } from '@/theme/typography';
import { parseDayKey } from '@/user/day';
import {
  useDayCompletions,
  useDhikr,
  useSessionsToday,
  useStreaks,
  useTodayKey,
  useTodayProgress,
} from '@/user/hooks';
import type { GoalProgress, Streak } from '@/user/types';

/** The fortnight Home shows. The year lives on Progress. */
const STRIP_DAYS = 14;

/**
 * The Home tab (spec §6.2), and the app's entry route — `(home)` is a group, so
 * this answers `/`.
 *
 * Home is also where two things live that deliberately did not get a tab of
 * their own (§6.1): Progress (§6.7), because engagement belongs on the
 * dashboard, and Settings (§6.8) behind a gear, because configuration is not a
 * destination. Both push onto this tab's own stack.
 *
 * Three things about this screen are load-bearing rather than layout:
 *
 * - **It renders with no skeleton and no effect** (§9). Every number comes from
 *   a synchronous read, and today's comes from a single `daily_summary` row —
 *   which is the whole reason that table is a rollup written in the same
 *   transaction as the ledger (§4.4) rather than an aggregate computed here.
 * - **It mounts on every cold start**, because native tabs render all five
 *   eagerly (§6.1). Nothing expensive may happen at mount, which is the second
 *   reason for the one-row read.
 * - **Personalisation shows up here and nowhere else.** The practices chosen at
 *   onboarding (§6.12) set which cards appear and in what order. It does not
 *   touch the tab bar.
 *
 * **Resume is a first-class slot**, not a footnote: cutting the friction of
 * *restarting* does more for return visits than any milestone (§6.2).
 */
export default function HomeScreen() {
  const todayKey = useTodayKey();
  const progress = useTodayProgress();
  const streaks = useStreaks();
  const recent = useDayCompletions(STRIP_DAYS);

  const met = progress.filter((entry) => entry.met).length;

  const dateLine = useMemo(
    () =>
      parseDayKey(todayKey).toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [todayKey]
  );

  return (
    <Screen
      title="Today"
      subtitle={dateLine}
      action={
        <Link href="/progress" style={styles.headerLink}>
          <Text variant="label" color="primary">
            Progress
          </Text>
        </Link>
      }>
      <TodayPanel progress={progress} met={met} />

      {/* One block, not one child each: `Screen` puts `spacing.xl` between its
          children, which would space these out into separate cards rather than
          the list they are. */}
      <View style={styles.practices}>
        {progress.map((entry) => (
          <PracticeRow
            key={entry.practice}
            progress={entry}
            streak={streaks.get(entry.practice)}
          />
        ))}
      </View>

      <Panel lattice="edges" style={styles.strip}>
        <Text variant="label">The last fortnight</Text>
        {/* Home's content padding plus the panel's own, both `spacing.lg`. */}
        <LatticeStrip days={recent} inset={spacing.lg * 4} />
      </Panel>

      <Resume />

      <ReferenceScreens />

      <Placeholder
        milestone="M5 · M6"
        sections="§6.2, §6.5, §6.6"
        holds={[
          'Next-prayer countdown with a compact timetable and check row',
          'A greeting and Hijri date that follow the Islamic time of day',
          'A time-aware adhkar suggestion, sunset included',
          'Hadith of the day and the nightly recitations checklist',
        ]}
      />
    </Screen>
  );
}

/**
 * The day as one ring: the share of the practices the user asked for that they
 * have met. It is the same number the lattice year fills a star with, so the
 * two agree by construction.
 */
function TodayPanel({ progress, met }: { progress: GoalProgress[]; met: number }) {
  const colors = useColors();
  const total = progress.length;

  return (
    <Panel tone="neutral" lattice="left" style={styles.today}>
      <ProgressRing
        size={104}
        strokeWidth={9}
        progress={total > 0 ? met / total : 0}
        color={colors.secondary}>
        <Text variant="title" color="neutralContent">
          {met}
        </Text>
        <Text variant="caption" color="neutralContent" style={styles.muted}>
          of {total}
        </Text>
      </ProgressRing>

      <View style={styles.todayCopy}>
        <Text variant="heading" color="neutralContent">
          {total === 0
            ? 'Nothing being tracked yet'
            : met === total
              ? 'Everything you set for today'
              : `${total - met} left of what you set`}
        </Text>
        <Text variant="caption" color="neutralContent" style={styles.muted}>
          {total === 0
            ? 'Choose what to track and the day will fill in here.'
            : 'Your own minimums, not anyone else’s.'}
        </Text>
      </View>
    </Panel>
  );
}

function PracticeRow({
  progress,
  streak,
}: {
  progress: GoalProgress;
  streak: Streak | undefined;
}) {
  const colors = useColors();

  return (
    <View style={[styles.practice, { borderColor: colors.base300 }]}>
      <ProgressRing size={44} strokeWidth={5} progress={progress.fraction} />
      <View style={styles.practiceCopy}>
        <Text variant="bodyStrong">{PRACTICE_LABEL[progress.practice]}</Text>
        <Text variant="caption" style={styles.muted}>
          {formatProgress(progress)}
          {streak ? ` · ${formatStreak(streak)}` : ''}
        </Text>
      </View>
    </View>
  );
}

/**
 * Where to pick up. Reading and dhikr have somewhere to return to today;
 * listening and adhkar get theirs when M4 and M6 give them one.
 */
function Resume() {
  const sessions = useSessionsToday();
  const lastRead = useLastRead();
  const chapter = useChapter(lastRead?.surah ?? 1);

  const openSitting = sessions.find(
    (session) => session.completedAt === null && session.count > 0
  );
  const dhikr = useDhikr(openSitting?.dhikrId ?? lastDhikrId());

  if (!dhikr && !lastRead) return null;

  return (
    <View style={styles.resume}>
      <Text variant="heading">Carry on</Text>
      {dhikr ? (
        <ResumeCard
          href={`/dhikr/${dhikr.id}`}
          title={dhikr.name}
          detail={
            openSitting
              ? `${openSitting.count} of ${openSitting.target} counted`
              : `${dhikr.target} a sitting`
          }
        />
      ) : null}
      {lastRead && chapter ? (
        <ResumeCard
          href={`/quran/${lastRead.surah}`}
          title={chapter.nameSimple}
          detail={`Ayah ${lastRead.ayah}`}
        />
      ) : null}
    </View>
  );
}

function ResumeCard({
  href,
  title,
  detail,
}: {
  href: string;
  title: string;
  detail: string;
}) {
  const colors = useColors();
  return (
    <Link href={href} asChild>
      <Pressable
        style={({ pressed }) => [
          styles.resumeCard,
          { borderColor: colors.base300, backgroundColor: pressed ? colors.base200 : 'transparent' },
        ]}>
        <View style={styles.practiceCopy}>
          <Text variant="bodyStrong">{title}</Text>
          <Text variant="caption" style={styles.muted}>
            {detail}
          </Text>
        </View>
        <Text variant="label" color="primary">
          →
        </Text>
      </Pressable>
    </Link>
  );
}

/**
 * Temporary. The two reference screens are not product surfaces — they exist to
 * be opened on a device — and Home is the only place to reach them. Delete this
 * block when Settings lands.
 */
function ReferenceScreens() {
  const colors = useColors();

  return (
    <Panel lattice={false} style={styles.panel}>
      <Text variant="heading">Reference screens</Text>
      <Text variant="caption" style={styles.muted}>
        Not product screens. They render the design language and the corpus layer
        so both can be checked on a device.
      </Text>
      <View style={styles.links}>
        {(
          [
            ['/design-check', 'Design foundation'],
            ['/quran-check', 'Quran corpus'],
          ] as const
        ).map(([href, label]) => (
          <Link
            key={href}
            href={href}
            style={[
              styles.chip,
              textVariants.label,
              { color: colors.primary, borderColor: colors.base300 },
            ]}>
            {label} →
          </Link>
        ))}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  muted: { opacity: 0.75 },
  headerLink: { paddingHorizontal: spacing.sm },
  today: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  todayCopy: { flex: 1, gap: spacing.xs },
  practices: { marginTop: -spacing.sm },
  practice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  practiceCopy: { flex: 1, gap: 2 },
  strip: { gap: spacing.md },
  resume: { gap: spacing.sm },
  resumeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
  },
  panel: { gap: spacing.sm },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
