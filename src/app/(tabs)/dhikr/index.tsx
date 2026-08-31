import { Link, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Placeholder } from '@/components/ui/placeholder';
import { ScreenHeader, ScreenRoot } from '@/components/ui/screen';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { lastDhikrId } from '@/dhikr/preferences';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';
import { useDhikrs, useSessionsToday, useToday } from '@/user/hooks';
import type { Dhikr } from '@/user/types';

/**
 * The Dhikr tab (spec §6.3, §6.6). One tab covering what the web app splits
 * across four sections — counter, adhkar, duas, 99 Names — because they are one
 * mental category and only a web nav bar has room to separate them (§6.1).
 *
 * The counter is what M2 fills in. The rest of the tab is M6 content, and the
 * placeholder below still names it.
 *
 * **Resume is the first row, not a banner.** Re-tapping the active tab pops this
 * stack to its root (`NAVIGATION.md`, consequence 5), so someone mid-sitting can
 * land back here without meaning to; the sitting they were on has to be one tap
 * away. §6.2 makes the same argument for Home — cutting the friction of
 * restarting does more for return visits than any milestone.
 */
export default function DhikrScreen() {
  const dhikrs = useDhikrs();
  const sessions = useSessionsToday();
  const today = useToday();
  const router = useRouter();

  /**
   * Today's count per dhikr, so a row can show what it has already carried.
   * Sittings, not the ledger: the ledger row and the session row hold the same
   * number, and this list is already reading sessions.
   */
  const countsToday = useMemo(() => {
    const counts = new Map<string, number>();
    for (const session of sessions) {
      counts.set(session.dhikrId, (counts.get(session.dhikrId) ?? 0) + session.count);
    }
    return counts;
  }, [sessions]);

  const resume = useMemo(() => {
    const open = sessions.find((session) => session.completedAt === null && session.count > 0);
    const id = open?.dhikrId ?? lastDhikrId();
    return dhikrs.find((dhikr) => dhikr.id === id) ?? null;
  }, [sessions, dhikrs]);

  return (
    <ScreenRoot>
      <FlatList
        data={dhikrs}
        keyExtractor={(dhikr) => dhikr.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader
              title="Dhikr"
              subtitle={
                today.dhikrCount > 0
                  ? `${today.dhikrCount} counted today`
                  : 'Counter, adhkar, duas, and the 99 Names'
              }
              action={
                <Link href="/dhikr/edit" style={styles.add}>
                  <Text variant="label" color="primary">
                    New
                  </Text>
                </Link>
              }
            />
            {resume ? <ResumeCard dhikr={resume} count={countsToday.get(resume.id) ?? 0} /> : null}
          </View>
        }
        renderItem={({ item }) => (
          <DhikrRow
            dhikr={item}
            countToday={countsToday.get(item.id) ?? 0}
            onPress={() => router.push(`/dhikr/${item.id}`)}
          />
        )}
        ListFooterComponent={
          <View style={styles.footer}>
            <Placeholder
              milestone="M6"
              sections="§6.6"
              holds={[
                'Morning and evening adhkar as sessions with per-item counters',
                'Hisnul Muslim duas with favourites',
                'The 99 Names, and share cards for all of it',
              ]}
            />
          </View>
        }
      />
    </ScreenRoot>
  );
}

function ResumeCard({ dhikr, count }: { dhikr: Dhikr; count: number }) {
  return (
    <Link href={`/dhikr/${dhikr.id}`} asChild>
      <Pressable>
        <Panel tone="neutral" lattice="left" style={styles.resume}>
          <Text variant="label" color="neutralContent" style={styles.muted}>
            Carry on
          </Text>
          <Text variant="title" color="neutralContent">
            {dhikr.name}
          </Text>
          <Text variant="caption" color="neutralContent" style={styles.muted}>
            {count} of {dhikr.target} today
          </Text>
        </Panel>
      </Pressable>
    </Link>
  );
}

function DhikrRow({
  dhikr,
  countToday,
  onPress,
}: {
  dhikr: Dhikr;
  countToday: number;
  onPress: () => void;
}) {
  const colors = useColors();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.base200 : 'transparent',
          borderColor: colors.base300,
        },
      ]}>
      <StarBadge size={38} outline fill={colors.base100}>
        <Text variant="label" color="primary">
          {dhikr.target}
        </Text>
      </StarBadge>

      <View style={styles.rowText}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {dhikr.name}
        </Text>
        {dhikr.transliteration ? (
          <Text variant="caption" style={styles.muted} numberOfLines={1}>
            {dhikr.transliteration}
          </Text>
        ) : null}
      </View>

      {dhikr.arabic ? (
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={[styles.arabic, { color: colors.baseContent }]}>
          {dhikr.arabic}
        </Text>
      ) : null}

      {countToday > 0 ? (
        <Text variant="label" color="primary">
          {countToday}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.huge, gap: spacing.xs },
  header: { gap: spacing.lg, marginBottom: spacing.md },
  footer: { marginTop: spacing.xl },
  muted: { opacity: 0.7 },
  add: { paddingHorizontal: spacing.sm },
  resume: { gap: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET + spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.field,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, gap: 2 },
  arabic: { fontFamily: fontFamily.naskh, fontSize: 20, lineHeight: 36, flexShrink: 1 },
});
