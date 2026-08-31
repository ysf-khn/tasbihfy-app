import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { ProgressRing } from '@/components/ui/progress-ring';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useLayoutSettings } from '@/quran/layout';
import { useUserDb } from '@/user/db';
import { useCompletedKhatmas, useCurrentKhatma } from '@/user/hooks';
import { khatmaPace, restartKhatma } from '@/user/quran';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';

/** The 6,236-ayah spine, and the bundled layout's page count when there is one. */
const TOTAL_AYAHS = 6236;

/**
 * Khatma (spec §6.7).
 *
 * "The strongest long-horizon motivator, and unlike a badge it is a real
 * religious milestone rather than an invented one." Three things follow from
 * that and are visible here:
 *
 * - **It is measured in pages once a layout is bundled, in ayahs before**
 *   (§6.7, §6.11 stage 1) — "page 47 of 604" is legible in a way "ayah 512 of
 *   6,236" is not, which is the second reason stage 1 belongs in M3.
 * - **Pace is a projection, not a target.** "At this rate, 87 days" describes
 *   what the user has been doing. It is not a deadline, nothing is late, and
 *   the line disappears rather than guessing when there is too little to
 *   project from.
 * - **Nothing here scores.** Completed khatmas are counted because finishing
 *   the Quran is a fact about what someone did; there is no tier for having
 *   done it more often.
 *
 * A khatma is not started by a button — it opens on the first reading the
 * ledger sees, because it describes what someone is doing rather than a
 * commitment they had to make first. "Start over" exists for the one case that
 * needs a decision: putting a half-finished reading behind you.
 */
export function KhatmaCard() {
  const colors = useColors();
  const db = useUserDb();
  const layout = useLayoutSettings();

  const khatma = useCurrentKhatma();
  const completed = useCompletedKhatmas();

  if (!khatma) {
    return (
      <Panel style={styles.empty}>
        <Text variant="heading">Khatma</Text>
        <Text variant="caption" style={styles.muted}>
          A full reading of the Quran. It starts itself the first time you read, and it counts
          every ayah once however often you come back to it.
        </Text>
      </Panel>
    );
  }

  // Pages where the mushaf has them, ayahs where it does not. Both are counts
  // of what was covered, never of what it was worth.
  const inPages = layout.layout !== null;
  const total = inPages ? layout.layout!.pagesCount : TOTAL_AYAHS;
  const done = inPages ? khatma.pages : khatma.ayahs;
  const fraction = total > 0 ? Math.min(1, done / total) : 0;
  const pace = khatmaPace(khatma);

  const started = new Date(khatma.startedAt).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
  });

  return (
    <Panel lattice="left" style={styles.card}>
      <View style={styles.row}>
        <ProgressRing size={64} strokeWidth={7} progress={fraction} />
        <View style={styles.copy}>
          <Text variant="heading">Khatma</Text>
          <Text variant="title">
            {inPages ? `Page ${done} of ${total}` : `${done} of ${total} ayahs`}
          </Text>
          <Text variant="caption" style={styles.muted}>
            Started {started}
            {pace ? ` · at this rate, ${pace.daysRemaining} days` : ''}
          </Text>
        </View>
      </View>

      {completed.length > 0 ? (
        <Text variant="caption" style={{ color: colors.secondary }}>
          {completed.length === 1 ? 'One khatma finished' : `${completed.length} khatmas finished`}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start a new khatma"
        onPress={() =>
          Alert.alert(
            'Start a new khatma?',
            'This one is kept exactly as it stands — nothing you have read is un-counted.',
            [
              { text: 'Keep going', style: 'cancel' },
              { text: 'Start over', onPress: () => restartKhatma(db) },
            ]
          )
        }
        style={({ pressed }) => [
          styles.restart,
          {
            borderColor: colors.base300,
            backgroundColor: pressed ? withAlpha(colors.primary, 0.08) : 'transparent',
          },
        ]}>
        <Text variant="caption" style={{ color: colors.primary }}>
          Start over
        </Text>
      </Pressable>
    </Panel>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  empty: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  copy: { flex: 1, gap: 2 },
  muted: { opacity: 0.7 },
  restart: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: spacing.xs,
  },
});
