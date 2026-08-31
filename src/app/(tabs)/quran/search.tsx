import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useChapters, useVerseSearch } from '@/quran/hooks';
import { useReadingSettings } from '@/quran/preferences';
import type { ArabicScript, VerseContent } from '@/quran/types';
import type { SearchOptions } from '@/quran/search';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, textVariants } from '@/theme/typography';

type Field = NonNullable<SearchOptions['field']>;

/**
 * `auto` is the default and is what almost everyone wants: Arabic input
 * searches the ayah text and anything else searches the translations. The two
 * explicit choices exist for the case `auto` cannot see — searching an English
 * transliteration, or an Arabic word inside an Urdu translation.
 */
const FIELDS: { key: Field; label: string }[] = [
  { key: 'auto', label: 'Automatic' },
  { key: 'arabic', label: 'Arabic' },
  { key: 'translation', label: 'Translation' },
];

/**
 * Verse search (spec §6.4: "search is local FTS5 over Arabic
 * (diacritic-insensitive) + translations").
 *
 * The layer under this has existed since M1 and the screen is the last piece.
 * Three things it has to be honest about:
 *
 * - **It folds.** Both sides of the index go through `fold.ts`, which is why a
 *   fully vocalised `ٱلصِّرَٰطَ`, a bare `الصرط` and the modern `الصراط` all reach
 *   the same six ayahs. An unfolded query would silently return nothing.
 * - **It is asynchronous and debounced**, and the previous hits stay on screen
 *   while the next query runs — a list that settles rather than a list that
 *   blinks out. This is the one read whose cost the user sets rather than the
 *   schema: a one-letter prefix ranks most of the corpus.
 * - **Display text comes from `verse_texts`, never from the index.** The index
 *   holds a folded copy and folding is lossy; showing it would be showing an
 *   ayah with its harakat stripped.
 */
export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const chapters = useChapters();
  const { script, translationIds } = useReadingSettings();

  const [query, setQuery] = useState('');
  const [field, setField] = useState<Field>('auto');

  const options = useMemo(
    () => ({ script, translations: translationIds, field, limit: 60 }),
    [script, translationIds, field]
  );
  const { results, isSearching } = useVerseSearch(query, options);

  const chapterName = (surah: number) =>
    chapters.find((chapter) => chapter.id === surah)?.nameSimple ?? `Surah ${surah}`;

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Search' }} />

      <View style={styles.controls}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="A word, a phrase, or 2:255"
          placeholderTextColor={withAlpha(colors.baseContent, 0.45)}
          autoFocus
          autoCorrect={false}
          clearButtonMode="while-editing"
          style={[
            styles.input,
            textVariants.body,
            {
              backgroundColor: colors.base200,
              borderColor: colors.base300,
              color: colors.baseContent,
            },
          ]}
        />
        <View style={styles.fields}>
          {FIELDS.map((option) => {
            const active = option.key === field;
            return (
              <Pressable
                key={option.key}
                onPress={() => setField(option.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.primary : colors.base300,
                    backgroundColor: active ? withAlpha(colors.primary, 0.1) : 'transparent',
                  },
                ]}>
                <Text variant="caption" style={{ color: active ? colors.primary : colors.baseContent }}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        data={results?.hits ?? []}
        keyExtractor={(hit) => hit.verse.verseKey}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <Text variant="caption" style={[styles.status, { color: colors.baseContent }]}>
            {query.trim() === ''
              ? 'Arabic without harakat finds the same ayah as Arabic with them.'
              : isSearching
                ? 'Searching…'
                : results
                  ? `${results.total} ${results.total === 1 ? 'ayah' : 'ayahs'}${
                      results.total > results.hits.length ? `, showing ${results.hits.length}` : ''
                    }`
                  : ''}
          </Text>
        }
        ListEmptyComponent={
          query.trim() !== '' && !isSearching ? (
            <Text variant="body" style={styles.empty}>
              Nothing matches “{query}”.
            </Text>
          ) : null
        }
        renderItem={({ item }) => (
          <Hit
            content={item}
            surahName={chapterName(item.verse.surah)}
            script={script}
            onPress={() =>
              router.push({
                pathname: '/quran/[surah]',
                params: { surah: item.verse.surah, ayah: item.verse.ayah },
              })
            }
          />
        )}
      />
    </View>
  );
}

function Hit({
  content,
  surahName,
  script,
  onPress,
}: {
  content: VerseContent;
  surahName: string;
  script: ArabicScript;
  onPress: () => void;
}) {
  const colors = useColors();
  const { verse } = content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${surahName}, ayah ${verse.ayah}`}
      style={({ pressed }) => [
        styles.hit,
        { borderColor: colors.base300, backgroundColor: pressed ? colors.base200 : 'transparent' },
      ]}>
      <Text variant="caption" style={{ color: colors.primary }}>
        {surahName} · {verse.verseKey}
      </Text>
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
      {content.translations[0] ? (
        <Text variant="body" numberOfLines={2} style={styles.muted}>
          {content.translations[0].text}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  controls: { padding: spacing.lg, gap: spacing.md },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fields: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.huge, gap: spacing.md },
  status: { opacity: 0.6, paddingBottom: spacing.sm },
  empty: { opacity: 0.7, paddingVertical: spacing.xl },
  hit: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  muted: { opacity: 0.75 },
});
