import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Text } from '@/components/ui/text';
import { toArabicNumerals } from '@/quran/numerals';
import type { Chapter } from '@/quran/types';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/** One surah in the index. Latin name and meta on the left, Arabic name right. */
export function SurahRow({ chapter, resumeAyah }: { chapter: Chapter; resumeAyah?: number }) {
  const colors = useColors();

  return (
    <Link
      href={{ pathname: '/quran/[surah]', params: { surah: chapter.id } }}
      asChild
      // Continue where this surah was left, rather than at its first ayah.
      // Passing it as a param keeps the reader free of a second source of truth.
      push>
      <Pressable
        style={({ pressed }) => [
          styles.row,
          { borderBottomColor: colors.base300 },
          pressed && { backgroundColor: colors.base200 },
        ]}
        accessibilityRole="link"
        accessibilityLabel={`${chapter.nameSimple}, surah ${chapter.id}, ${chapter.versesCount} ayahs`}>
        <StarBadge size={40} fill={colors.base200} outline>
          <Text style={[styles.number, { color: colors.primary }]}>
            {toArabicNumerals(chapter.id)}
          </Text>
        </StarBadge>

        <View style={styles.names}>
          <Text variant="bodyStrong">{chapter.nameComplex ?? chapter.nameSimple}</Text>
          <Text variant="caption" style={styles.meta}>
            {chapter.revelationPlace === 'madinah' ? 'Madinah' : 'Makkah'} ·{' '}
            {chapter.versesCount} {chapter.versesCount === 1 ? 'ayah' : 'ayahs'}
            {resumeAyah && resumeAyah > 1 ? ` · left at ${resumeAyah}` : ''}
          </Text>
        </View>

        <Text style={[styles.arabic, { color: colors.baseContent }]}>{chapter.nameArabic}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: MIN_TOUCH_TARGET + spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  number: { fontFamily: fontFamily.naskh, fontSize: 14 },
  names: { flex: 1, gap: 2 },
  meta: { opacity: 0.65 },
  arabic: { fontFamily: fontFamily.naskh, fontSize: 20 },
});
