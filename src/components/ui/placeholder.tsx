import { StyleSheet, View } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { spacing } from '@/theme/tokens';

type PlaceholderProps = {
  /** The milestone from spec §10 that builds this tab, e.g. `M5`. */
  milestone: string;
  /** The spec sections it implements, e.g. `§6.3, §6.6`. */
  sections: string;
  /** What the finished tab holds, in the order the spec lists it. */
  holds: readonly string[];
};

/**
 * Temporary. Stands in for a tab whose feature has not been built, so the shell
 * can be navigated and checked end to end before any of the five tabs has
 * content. Every use of this is deleted by the milestone it names — if one is
 * still here after M6, something was forgotten.
 */
export function Placeholder({ milestone, sections, holds }: PlaceholderProps) {
  const colors = useColors();

  return (
    <Panel tone="neutral" lattice="left" style={styles.panel}>
      <View style={styles.head}>
        <StarBadge size={44} fill={colors.secondary}>
          <Text variant="label" style={{ color: colors.secondaryContent }}>
            {milestone}
          </Text>
        </StarBadge>
        <View style={styles.headCopy}>
          <Text variant="title" style={{ color: colors.neutralContent }}>
            Not built yet
          </Text>
          <Text variant="caption" style={[styles.muted, { color: colors.neutralContent }]}>
            Spec {sections}
          </Text>
        </View>
      </View>

      <View style={styles.list}>
        {holds.map((item) => (
          <View key={item} style={styles.row}>
            <View style={[styles.bullet, { backgroundColor: colors.secondary }]} />
            <Text style={[styles.itemText, { color: colors.neutralContent }]}>{item}</Text>
          </View>
        ))}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headCopy: { flex: 1, gap: spacing.xs },
  muted: { opacity: 0.75 },
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  bullet: { width: 5, height: 5, borderRadius: 999, marginTop: 8 },
  itemText: { flex: 1 },
});
