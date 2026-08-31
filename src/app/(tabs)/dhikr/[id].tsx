import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Celebration } from '@/components/dhikr/celebration';
import { OrnamentDivider } from '@/components/geometry/ornaments';
import { ProgressRing } from '@/components/ui/progress-ring';
import { ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { crossedMilestone, isComplete, type Milestone } from '@/dhikr/milestones';
import { rememberLastDhikr, useCounterSettings } from '@/dhikr/preferences';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily, textVariants } from '@/theme/typography';
import { useUserDb } from '@/user/db';
import { completeSession, resetSession, setSessionCount } from '@/user/dhikrs';
import { useCounterSession, useDhikr, useToday } from '@/user/hooks';
import type { Dhikr, DhikrSession } from '@/user/types';

/**
 * The dhikr counter (spec §6.3).
 *
 * The rules it is built around, in the order they matter:
 *
 * - **Tap anywhere.** The count is the screen, not a button on it. The controls
 *   at the bottom are the only things that are not the counter, and they are
 *   children of the same pressable, so they take their own touches first.
 * - **`onPressIn`, not `onPress`.** A counter that waits to see whether a touch
 *   becomes a tap or a drag feels broken at speed. The count moves on contact,
 *   with the haptic, and the write follows in the same handler.
 * - **Every tap is saved.** `setSessionCount` writes the session row and its
 *   ledger row in one transaction (§4.4), so a killed app never loses a count
 *   and Home is never behind the counter. No debounce, no flush queue — SQLite
 *   is fast enough that adding either would be inventing a problem.
 * - **The count on screen is React state, not a database read.** The database
 *   is where it is *kept*; re-reading it per tap would make the number on screen
 *   wait for a write it already knows the result of.
 *
 * The one thing this screen deliberately does not do is judge. Milestones mark
 * a position in the count and nothing else (§6.7) — see `milestones.ts`.
 */
export default function CounterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const dhikr = useDhikr(id ?? null);
  const { session, restart } = useCounterSession(id ?? null);

  useEffect(() => {
    if (id) rememberLastDhikr(id);
  }, [id]);

  if (!dhikr || !session) {
    return (
      <ScreenRoot style={styles.missing}>
        <Stack.Screen options={{ headerShown: true, title: 'Dhikr' }} />
        <Text variant="heading">This dhikr is no longer saved</Text>
        <Text variant="caption" style={styles.muted}>
          It was deleted. Everything counted with it is still in your history.
        </Text>
      </ScreenRoot>
    );
  }

  // Keyed by the sitting: a reset opens a new session, and the count on screen
  // should start from that row rather than be reconciled into the old state.
  return <Counter key={session.id} dhikr={dhikr} session={session} onRestart={restart} />;
}

function Counter({
  dhikr,
  session,
  onRestart,
}: {
  dhikr: Dhikr;
  session: DhikrSession;
  onRestart: (next: DhikrSession) => void;
}) {
  const colors = useColors();
  const db = useUserDb();
  const settings = useCounterSettings();
  const today = useToday();

  // The count lives in a ref as well as in state. Taps arrive as separate
  // native events and each one has to see the result of the last, which state
  // read from a closure cannot promise; and the write, the haptic and the
  // milestone check are effects, which a state updater is not allowed to be.
  const countRef = useRef(session.count);
  const [count, setCount] = useState(session.count);
  const [milestone, setMilestone] = useState<Milestone | null>(null);
  const [celebrateAt, setCelebrateAt] = useState(0);

  useEffect(() => {
    if (!settings.keepAwake) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [settings.keepAwake]);

  const tap = useCallback(() => {
    const previous = countRef.current;
    const next = previous + 1;
    countRef.current = next;
    setCount(next);
    setSessionCount(db, session.id, next);

    // A milestone marks the tap that crossed it and no other, so it clears on
    // the next tap rather than sitting there being congratulatory.
    setMilestone(crossedMilestone(previous, next, session.target));

    const justCompleted =
      isComplete(next, session.target) && !isComplete(previous, session.target);
    if (justCompleted) {
      completeSession(db, session.id);
      setCelebrateAt(next);
    }

    if (settings.haptics) {
      if (justCompleted) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, [db, session.id, session.target, settings.haptics]);

  const restart = useCallback(() => {
    onRestart(resetSession(db, session.id));
  }, [db, onRestart, session.id]);

  const progress = session.target > 0 ? Math.min(1, count / session.target) : 0;

  return (
    <ScreenRoot>
      <Stack.Screen
        options={{
          headerShown: true,
          title: dhikr.name,
          headerRight: () => (
            <Link href={{ pathname: '/dhikr/edit', params: { id: dhikr.id } }} style={styles.headerLink}>
              <Text variant="label" color="primary">
                Edit
              </Text>
            </Link>
          ),
        }}
      />

      {/*
        A `ScrollView` around a screen that does not scroll, because the native
        tab bar only gives a screen automatic content insets if its scrollable
        is findable as the first child — and its height cannot be measured, so
        there is no other way to keep the controls out from under it
        (`src/components/ui/screen.tsx`, `NAVIGATION.md`). It also earns its
        keep on a short screen, where the ring and the controls do not both fit.
      */}
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable
          style={styles.surface}
          onPressIn={tap}
          accessibilityRole="button"
          accessibilityLabel={`Count ${dhikr.name}. ${count} of ${session.target}.`}>
          <View style={styles.words}>
            {dhikr.arabic ? (
              <Text
                allowFontScaling={false}
                style={[styles.arabic, { color: colors.baseContent }]}>
                {dhikr.arabic}
              </Text>
            ) : null}
            {dhikr.transliteration ? (
              <Text variant="bodyStrong" style={styles.centred}>
                {dhikr.transliteration}
              </Text>
            ) : null}
            {dhikr.translation ? (
              <Text variant="caption" style={[styles.centred, styles.muted]}>
                {dhikr.translation}
              </Text>
            ) : null}
          </View>

          <ProgressRing size={RING_SIZE} progress={progress} marker>
            <Text style={[styles.count, { color: colors.baseContent }]}>{count}</Text>
            <Text variant="label" style={styles.muted}>
              of {session.target}
            </Text>
          </ProgressRing>

          {/* Fixed height: a message appearing must not shift the ring under the
              thumb mid-count. */}
          <View style={styles.milestone}>
            {milestone ? (
              <Text variant="bodyStrong" color="primary">
                {milestone.message}
              </Text>
            ) : null}
          </View>

          <View style={styles.footer}>
            <OrnamentDivider style={styles.divider} />
            <Text variant="caption" style={styles.muted}>
              {today.dhikrCount} counted today
            </Text>

            <View style={styles.controls}>
              <ControlButton label="Reset" onPress={restart} />
              <ControlButton
                label={settings.haptics ? 'Vibration on' : 'Vibration off'}
                active={settings.haptics}
                onPress={() => settings.setHaptics(!settings.haptics)}
              />
              <ControlButton
                label={settings.keepAwake ? 'Screen stays on' : 'Screen may sleep'}
                active={settings.keepAwake}
                onPress={() => settings.setKeepAwake(!settings.keepAwake)}
              />
            </View>
          </View>
        </Pressable>
      </ScrollView>

      <Celebration trigger={celebrateAt} />
    </ScreenRoot>
  );
}

function ControlButton({
  label,
  active = false,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.control,
        {
          borderColor: active ? colors.primary : colors.base300,
          backgroundColor: colors.base100,
        },
      ]}>
      <Text variant="label" color={active ? 'primary' : 'baseContent'}>
        {label}
      </Text>
    </Pressable>
  );
}

const RING_SIZE = 240;
const KEEP_AWAKE_TAG = 'tasbihfy-counter';

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  missing: { padding: spacing.lg, gap: spacing.sm, justifyContent: 'center' },
  muted: { opacity: 0.7 },
  centred: { textAlign: 'center' },
  headerLink: { paddingHorizontal: spacing.sm, ...textVariants.label },
  surface: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  words: { alignItems: 'center', gap: spacing.xs },
  arabic: {
    fontFamily: fontFamily.naskh,
    fontSize: 34,
    lineHeight: 62,
    textAlign: 'center',
  },
  count: { fontFamily: fontFamily.bold, fontSize: 56, lineHeight: 62 },
  milestone: { height: 24, justifyContent: 'center' },
  footer: { alignItems: 'center', alignSelf: 'stretch' },
  divider: { alignSelf: 'stretch' },
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  control: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
