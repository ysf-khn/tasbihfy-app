import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Placeholder } from '@/components/ui/placeholder';
import { Screen } from '@/components/ui/screen';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import { textVariants } from '@/theme/typography';

/**
 * The Home tab (spec §6.2), and the app's entry route — `(home)` is a group, so
 * this answers `/`.
 *
 * Home is also where two things live that deliberately did not get a tab of
 * their own (§6.1): Progress (§6.7), because engagement belongs on the
 * dashboard, and Settings (§6.8) behind a gear, because configuration is not a
 * destination. Both push onto this tab's own stack.
 */
export default function HomeScreen() {
  return (
    <Screen title="Tasbihfy" subtitle="Everything for the day, in one place">
      <Placeholder
        milestone="M2"
        sections="§6.2, §6.7, §6.8"
        holds={[
          'Today strip — dhikr count, streak, and the session to resume',
          'Next-prayer countdown with a compact timetable and check row',
          'A time-aware adhkar suggestion, sunset included',
          'Hadith of the day and the nightly recitations checklist',
          'Progress, with the streak and the two-week strip',
          'Settings behind a gear — theme, scripts, audio, backups, credits',
        ]}
      />
      <ReferenceScreens />
    </Screen>
  );
}

/**
 * Temporary. The two reference screens are not product surfaces — they exist to
 * be opened on a device — and until Home has real content this is the only way
 * to reach them. Delete this block with the placeholder above it.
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
  panel: { gap: spacing.sm },
  muted: { opacity: 0.7 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
