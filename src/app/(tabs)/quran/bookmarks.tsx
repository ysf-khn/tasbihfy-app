import { Stack, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Text } from '@/components/ui/text';
import { useChapters, useVersesByIds } from '@/quran/hooks';
import { toArabicNumerals } from '@/quran/numerals';
import { useReadingSettings } from '@/quran/preferences';
import { useUserDb } from '@/user/db';
import { useBookmarks } from '@/user/hooks';
import { removeBookmark } from '@/user/quran';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, fontFamily } from '@/theme/typography';

/**
 * Bookmarks (spec §6.4).
 *
 * A bookmark stores the **verse**, never a page: page number is a property of
 * the layout (§6.11), so a bookmark made in one mushaf would point somewhere
 * else in another. The ayah text is read fresh out of the corpus in whatever
 * script the reader is set to, which is the same reason the basmala is never a
 * literal in source.
 *
 * Deleting one is confirmed and is a tombstone (§9's confirm-before-destroy,
 * §4.4's merge rules) — and it changes nothing about what was read: §6.7 does
 * not un-count anything.
 */
export default function BookmarksScreen() {
  const colors = useColors();
  const router = useRouter();
  const userDb = useUserDb();
  const chapters = useChapters();

  const bookmarks = useBookmarks();
  const { script, translationIds } = useReadingSettings();
  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );

  const verseIds = useMemo(() => bookmarks.map((bookmark) => bookmark.verseId), [bookmarks]);
  const verses = useVersesByIds(verseIds, readOptions);
  const byId = useMemo(
    () => new Map(verses.map((content) => [content.verse.id, content])),
    [verses]
  );

  const confirmRemove = (verseId: number, label: string) =>
    Alert.alert('Remove this bookmark?', label, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => removeBookmark(userDb, verseId),
      },
    ]);

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Bookmarks' }} />
      <FlatList
        data={bookmarks}
        keyExtractor={(bookmark) => bookmark.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text variant="body" style={styles.muted}>
              Nothing bookmarked yet. Press and hold an ayah in the reader to save it.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const content = byId.get(item.verseId);
          const chapter = chapters.find((entry) => entry.id === item.surah);
          const label = `${chapter?.nameSimple ?? `Surah ${item.surah}`} · ${item.surah}:${item.ayah}`;

          return (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/quran/[surah]',
                  params: { surah: item.surah, ayah: item.ayah },
                })
              }
              onLongPress={() => confirmRemove(item.verseId, label)}
              accessibilityRole="link"
              accessibilityLabel={label}
              accessibilityHint="Press and hold to remove"
              style={({ pressed }) => [
                styles.row,
                {
                  borderColor: colors.base300,
                  backgroundColor: pressed ? colors.base200 : 'transparent',
                },
              ]}>
              <View style={styles.rowHead}>
                <StarBadge size={26} fill={colors.base200} outline>
                  <Text
                    style={{
                      fontFamily: fontFamily.naskh,
                      fontSize: item.ayah > 99 ? 9 : 11,
                      color: colors.primary,
                    }}>
                    {toArabicNumerals(item.ayah)}
                  </Text>
                </StarBadge>
                <Text variant="caption" style={{ color: colors.primary }}>
                  {label}
                </Text>
              </View>
              {content ? (
                <Text
                  numberOfLines={2}
                  style={{
                    fontFamily: arabicFontFamily(script),
                    fontSize: 22,
                    lineHeight: 46,
                    color: colors.baseContent,
                    textAlign: 'right',
                    writingDirection: 'rtl',
                  }}
                  {...arabicTextFeatures}>
                  {content.text}
                </Text>
              ) : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { padding: spacing.lg, paddingBottom: spacing.huge, gap: spacing.md },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  empty: { padding: spacing.xl },
  muted: { opacity: 0.7 },
});
