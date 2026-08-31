import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { SurahRow } from '@/components/quran/surah-row';
import { ScreenHeader, ScreenRoot } from '@/components/ui/screen';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import { useChapterSearch, useVerse, useVersePages } from '@/quran/hooks';
import { useLayoutSettings } from '@/quran/layout';
import { useLastRead } from '@/quran/position';
import { useReadingSettings } from '@/quran/preferences';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily, textVariants } from '@/theme/typography';

/**
 * The surah index — the Quran tab's root (spec §6.4).
 *
 * A `FlatList` rather than the shared `Screen`, because 114 rows inside a
 * `ScrollView` would virtualise nothing. The cost is that the native tab bar
 * has limited FlatList support: re-tapping the tab will not scroll this list to
 * the top, and its scroll-edge detection can miss, which is why the tab bar is
 * configured with `disableTransparentOnScrollEdge`.
 *
 * The chapter read is synchronous and costs a fraction of a millisecond, which
 * matters more here than it looks: every tab mounts at launch, so this list is
 * built on a cold start whether or not anyone opens it.
 */
export default function SurahIndexScreen() {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const chapters = useChapterSearch(query);
  const lastRead = useLastRead();

  return (
    <ScreenRoot>
      <FlatList
        data={chapters}
        keyExtractor={(chapter) => String(chapter.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        renderItem={({ item }) => (
          <SurahRow
            chapter={item}
            resumeAyah={lastRead?.surah === item.id ? lastRead.ayah : undefined}
          />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader
              title="Quran"
              subtitle="114 surahs, four scripts, offline"
              action={<IndexActions />}
            />
            {lastRead ? <ContinueReading surah={lastRead.surah} ayah={lastRead.ayah} /> : null}
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search surahs"
              placeholderTextColor={withAlpha(colors.baseContent, 0.45)}
              autoCorrect={false}
              clearButtonMode="while-editing"
              style={[
                styles.search,
                textVariants.body,
                {
                  backgroundColor: colors.base200,
                  borderColor: colors.base300,
                  color: colors.baseContent,
                },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          <Text variant="body" style={[styles.empty, { color: colors.baseContent }]}>
            No surah matches “{query}”.
          </Text>
        }
      />
    </ScreenRoot>
  );
}

/**
 * The index's three ways out: search the whole corpus, the bookmarks, and the
 * reading settings. "Aa" is the reader convention for the last on both
 * platforms.
 */
function IndexActions() {
  return (
    <View style={styles.actions}>
      <IndexButton label="Search the Quran" text="⌕" href="/quran/search" />
      <IndexButton label="Bookmarks" text="★" href="/quran/bookmarks" />
      <IndexButton label="Reading settings" text="Aa" href="/quran/display" />
    </View>
  );
}

function IndexButton({ label, text, href }: { label: string; text: string; href: string }) {
  const colors = useColors();
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.displayButton,
          {
            borderColor: colors.base300,
            backgroundColor: pressed ? colors.base300 : colors.base200,
          },
        ]}>
        <Text style={{ fontFamily: fontFamily.semibold, fontSize: 16, color: colors.primary }}>
          {text}
        </Text>
      </Pressable>
    </Link>
  );
}

/**
 * The continue-reading card.
 *
 * It shows a page number when a layout is bundled (§6.11 stage 1), because
 * "page 47" is how most people describe where they are — and nothing about the
 * card *stores* a page: the position is the ayah, and the page is derived for
 * display.
 */
function ContinueReading({ surah, ayah }: { surah: number; ayah: number }) {
  const colors = useColors();
  const layout = useLayoutSettings();
  const { script } = useReadingSettings();
  const readOptions = useMemo(() => ({ script }), [script]);

  const content = useVerse(`${surah}:${ayah}`, readOptions);
  const verseIds = useMemo(() => (content ? [content.verse.id] : []), [content]);
  const page = useVersePages(layout.layout?.id ?? null, verseIds).get(content?.verse.id ?? -1);

  return (
    <Link href={{ pathname: '/quran/[surah]', params: { surah, ayah } }} asChild push>
      <Pressable accessibilityRole="link">
        <Panel tone="neutral" lattice="left" style={styles.resume}>
          <Text variant="caption" style={[styles.resumeLabel, { color: colors.secondary }]}>
            Continue reading
          </Text>
          <Text variant="title" style={{ color: colors.neutralContent }}>
            Surah {surah} · ayah {ayah}
            {page ? ` · page ${page}` : ''}
          </Text>
        </Panel>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.huge },
  header: { padding: spacing.lg, gap: spacing.lg },
  search: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
  },
  displayButton: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  resume: { gap: spacing.xs },
  resumeLabel: { textTransform: 'uppercase', letterSpacing: 0.6 },
  empty: { padding: spacing.lg, opacity: 0.7 },
});
