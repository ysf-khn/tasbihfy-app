import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OrnamentDivider } from '@/components/geometry/ornaments';
import { StarBadge } from '@/components/geometry/star-badge';
import { PRACTICE_BLURB, PRACTICE_LABEL, unitNoun } from '@/components/progress/copy';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useUserDb } from '@/user/db';
import { DEFAULT_GOALS } from '@/user/goals';
import { applyOnboarding } from '@/user/profile';
import { AVAILABLE_PRACTICES, DEFAULT_PRACTICES, type Practice } from '@/user/types';

import { markOnboardingSeen } from './state';

/**
 * The first run (spec §6.12), minus the two screens M5 owns.
 *
 * Five screens are specified. Three are here — the promise, the practice
 * picker, and the daily intention — and **location and reminders are not**,
 * because both configure a prayer engine that does not exist until M5.
 * Asking someone to confirm a calculation method the app cannot yet use, or to
 * grant notification permission for a reminder it cannot yet schedule, would
 * spend the one honest moment there is to ask.
 *
 * The four rules that hold whatever else changes:
 *
 * - **It never blocks.** Every screen is skippable and the skip is always
 *   visible, not hidden behind a corner. Skipping leaves the app on the
 *   defaults the first migration already seeded, which is why it costs nothing.
 * - **No account, ever, at any point.** Nothing here goes off the device, and
 *   the first screen says so before asking for anything.
 * - **It works offline.** Nothing in this flow touches a network.
 * - **Everything it sets is changeable** — the intentions on Progress, the
 *   practices wherever Settings lands.
 *
 * **What is not asked**: script, translation and reciter, all of which stay
 * inferred from locale (§4.2). Asking someone to choose between Uthmani and
 * Imlaei before they have seen either is a question they cannot answer.
 */

type Step = 'promise' | 'practices' | 'intention';

export function OnboardingFlow({ onDone }: { onDone: () => void }) {
  const db = useUserDb();
  const [step, setStep] = useState<Step>('promise');
  // Pre-selected, not empty: §4.2 already infers sensible defaults and §6.12
  // asks the user to confirm rather than to start from nothing. The order is
  // the order they are toggled, which is what orders Home's cards — the first
  // thing someone reaches for is the first thing they should see.
  const [chosen, setChosen] = useState<Practice[]>(() => [...DEFAULT_PRACTICES]);
  const [targets, setTargets] = useState<Partial<Record<Practice, number>>>({});

  function finish(practices: readonly Practice[], intentions: Partial<Record<Practice, number>>) {
    // A skip from the first screen leaves the seeded defaults exactly as they
    // are — `applyOnboarding` with an empty set would clear them, which is the
    // opposite of "skipping leaves the app fully usable".
    if (practices.length > 0) applyOnboarding(db, practices, intentions);
    markOnboardingSeen();
    onDone();
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {step === 'promise' ? (
        <ThePromise onContinue={() => setStep('practices')} onSkip={() => finish([], {})} />
      ) : null}

      {step === 'practices' ? (
        <Practices
          chosen={chosen}
          onToggle={(practice) =>
            setChosen((current) =>
              current.includes(practice)
                ? current.filter((entry) => entry !== practice)
                : [...current, practice]
            )
          }
          onContinue={() => setStep('intention')}
          onSkip={() => finish([], {})}
        />
      ) : null}

      {step === 'intention' ? (
        <Intention
          practices={chosen}
          targets={targets}
          onChange={(practice, value) =>
            setTargets((current) => ({ ...current, [practice]: value }))
          }
          onDone={() => finish(chosen, targets)}
          onSkip={() => finish(chosen, {})}
        />
      ) : null}
    </SafeAreaView>
  );
}

/**
 * Offline, no ads, no account, no tracking, no data leaving the device.
 *
 * A genuine differentiator in this category, and stating it once buys trust for
 * everything after — which is why it comes before anything is asked for rather
 * than in a privacy policy nobody opens.
 */
function ThePromise({ onContinue, onSkip }: { onContinue: () => void; onSkip: () => void }) {
  const colors = useColors();

  return (
    <Frame
      onPrimary={onContinue}
      primaryLabel="Continue"
      onSkip={onSkip}
      skipLabel="Skip setup">
      {/* The mark on its own. No glyph inside it: the only text that would
          belong there is scripture, and it would render in whichever UI face
          happened to map it. */}
      <View style={styles.mark}>
        <StarBadge size={76} fill={colors.primary} />
      </View>

      <Text variant="display" style={styles.centred}>
        Tasbihfy
      </Text>
      <Text variant="body" style={[styles.centred, styles.muted]}>
        The Quran, prayer times and your dhikr — all of it on this device.
      </Text>

      <OrnamentDivider />

      <View style={styles.promises}>
        {[
          ['Works offline', 'Every ayah, translation and prayer time is already here.'],
          ['No account', 'There is nothing to sign up for, now or later.'],
          ['No ads', 'Nothing is sold and nothing interrupts.'],
          ['No tracking', 'Nothing you read or count leaves this device.'],
        ].map(([title, detail]) => (
          <View key={title} style={styles.promise}>
            <View style={[styles.dot, { backgroundColor: colors.secondary }]} />
            <View style={styles.promiseCopy}>
              <Text variant="bodyStrong">{title}</Text>
              <Text variant="caption" style={styles.muted}>
                {detail}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Frame>
  );
}

/**
 * "What brings you here?" — the personalisation core (§6.12).
 *
 * It sets `profile`, which orders Home's cards and decides which goals exist.
 * It does **not** change the tab bar (§6.1).
 *
 * Only the practices the app can actually record are offered; see
 * `AVAILABLE_PRACTICES`.
 */
function Practices({
  chosen,
  onToggle,
  onContinue,
  onSkip,
}: {
  chosen: Practice[];
  onToggle: (practice: Practice) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const colors = useColors();

  return (
    <Frame
      onPrimary={onContinue}
      primaryLabel={chosen.length > 0 ? 'Continue' : 'Choose at least one'}
      primaryDisabled={chosen.length === 0}
      onSkip={onSkip}
      skipLabel="Not now">
      <Text variant="display">What brings you here?</Text>
      <Text variant="body" style={styles.muted}>
        Pick as many as you like. It sets what Home shows you first — you can
        change it whenever.
      </Text>

      <View style={styles.options}>
        {AVAILABLE_PRACTICES.map((practice) => {
          const active = chosen.includes(practice);
          return (
            <Pressable
              key={practice}
              onPress={() => onToggle(practice)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              style={[
                styles.option,
                {
                  borderColor: active ? colors.primary : colors.base300,
                  backgroundColor: active ? colors.base200 : 'transparent',
                },
              ]}>
              <StarBadge
                size={34}
                outline={!active}
                fill={active ? colors.primary : colors.base100}
              />
              <View style={styles.promiseCopy}>
                <Text variant="bodyStrong">{PRACTICE_LABEL[practice]}</Text>
                <Text variant="caption" style={styles.muted}>
                  {PRACTICE_BLURB[practice]}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </Frame>
  );
}

/**
 * "Your daily intention" — one small target per chosen practice.
 *
 * Framed as an intention rather than a goal because it is more accurate and it
 * reads as an invitation instead of a contract. The defaults are deliberately
 * tiny (§6.7): the low bar is the actual insight of this category, not the
 * streak, and the copy says so rather than leaving the user to guess that
 * bigger is not better here.
 */
function Intention({
  practices,
  targets,
  onChange,
  onDone,
  onSkip,
}: {
  practices: Practice[];
  targets: Partial<Record<Practice, number>>;
  onChange: (practice: Practice, value: number) => void;
  onDone: () => void;
  onSkip: () => void;
}) {
  return (
    <Frame onPrimary={onDone} primaryLabel="Begin" onSkip={onSkip} skipLabel="Use the defaults">
      <Text variant="display">Your daily intention</Text>
      <Text variant="body" style={styles.muted}>
        Small on purpose. A little every day outlasts a lot once.
      </Text>

      <View style={styles.options}>
        {practices.map((practice) => (
          <IntentionRow
            key={practice}
            practice={practice}
            value={targets[practice] ?? DEFAULT_GOALS[practice].target}
            onChange={(value) => onChange(practice, value)}
          />
        ))}
      </View>
    </Frame>
  );
}

function IntentionRow({
  practice,
  value,
  onChange,
}: {
  practice: Practice;
  value: number;
  onChange: (value: number) => void;
}) {
  const colors = useColors();
  const unit = DEFAULT_GOALS[practice].unit;
  const step = practice === 'dhikr' ? 11 : 1;
  const choices = useMemo(
    () => [1, 2, 3].map((multiple) => Math.max(1, DEFAULT_GOALS[practice].target * multiple)),
    [practice]
  );

  return (
    <Panel lattice={false} style={[styles.intention, { borderColor: colors.base300 }]}>
      <Text variant="bodyStrong">{PRACTICE_LABEL[practice]}</Text>
      <View style={styles.chips}>
        {choices.map((choice) => {
          const active = value === choice;
          return (
            <Pressable
              key={choice}
              onPress={() => onChange(choice)}
              style={[
                styles.chip,
                {
                  borderColor: active ? colors.primary : colors.base300,
                  backgroundColor: active ? colors.base100 : 'transparent',
                },
              ]}>
              <Text variant="label" color={active ? 'primary' : 'baseContent'}>
                {choice} {unitNoun(practice, unit, choice)}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => onChange(value + step)}
          accessibilityLabel="Increase"
          style={[styles.chip, { borderColor: colors.base300 }]}>
          <Text variant="label" color="primary">
            +
          </Text>
        </Pressable>
      </View>
      <Text variant="caption" style={styles.muted}>
        {value} {unitNoun(practice, unit, value) || 'a sitting'} a day
      </Text>
    </Panel>
  );
}

/**
 * The shell every step shares: content that scrolls, and a footer that does
 * not — so the skip is always on screen. §6.12 rule 1 is only true if the way
 * out is visible without scrolling to find it.
 */
function Frame({
  children,
  primaryLabel,
  primaryDisabled = false,
  onPrimary,
  skipLabel,
  onSkip,
}: {
  children: React.ReactNode;
  primaryLabel: string;
  primaryDisabled?: boolean;
  onPrimary: () => void;
  skipLabel: string;
  onSkip: () => void;
}) {
  const colors = useColors();

  return (
    <View style={styles.frame}>
      <ScrollView contentContainerStyle={styles.frameContent}>{children}</ScrollView>
      <View style={styles.footer}>
        <Pressable
          onPress={onPrimary}
          disabled={primaryDisabled}
          style={[
            styles.primary,
            { backgroundColor: colors.primary, opacity: primaryDisabled ? 0.4 : 1 },
          ]}>
          <Text variant="bodyStrong" color="primaryContent">
            {primaryLabel}
          </Text>
        </Pressable>
        <Pressable onPress={onSkip} style={styles.skip}>
          <Text variant="label" style={styles.muted}>
            {skipLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  frame: { flex: 1 },
  frameContent: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  muted: { opacity: 0.7 },
  centred: { textAlign: 'center' },
  mark: { alignItems: 'center', marginBottom: spacing.lg },
  promises: { gap: spacing.md, marginTop: spacing.sm },
  promise: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  promiseCopy: { flex: 1, gap: 2 },
  dot: { width: 6, height: 6, borderRadius: 999, marginTop: 8 },
  options: { gap: spacing.sm, marginTop: spacing.md },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    minHeight: MIN_TOUCH_TARGET + spacing.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  intention: { gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footer: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.sm },
  primary: {
    minHeight: MIN_TOUCH_TARGET + 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.field,
  },
  skip: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
