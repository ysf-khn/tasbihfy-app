import { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeadingRule, OrnamentDivider } from '@/components/geometry/ornaments';
import { StarBadge } from '@/components/geometry/star-badge';
import { Panel } from '@/components/ui/surface';
import { Text } from '@/components/ui/text';
import {
  ARABIC_SCRIPTS,
  useBuildInfo,
  useChapter,
  useReadingSettings,
  useSurah,
  useVerseSearch,
  useWords,
  type VerseContent,
} from '@/quran';
import { withAlpha } from '@/theme/color-utils';
import { useTheme } from '@/theme/theme-provider';
import { radii, spacing } from '@/theme/tokens';
import {
  ARABIC_SIZE_STEPS,
  DEFAULT_ARABIC_SIZE_STEP,
  arabicFontFamily,
  arabicLineHeight,
  textVariants,
} from '@/theme/typography';

/**
 * Corpus reference screen. Not a product screen — the counterpart to the design
 * foundation at `/design-check`, it exercises every part of the runtime layer over
 * `quran.db` (open, per-script text, stacked translations, word-by-word, FTS
 * search) so the data can be checked on a device before the reader in spec §6.4
 * is built on it.
 */
export default function QuranCheckScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');

  const build = useBuildInfo();
  const settings = useReadingSettings();
  const { script, translationIds } = settings;

  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );

  const chapter = useChapter(1);
  const fatihah = useSurah(1, readOptions);
  const firstVerseIds = useMemo(() => fatihah.slice(0, 1).map((v) => v.verse.id), [fatihah]);
  const words = useWords(firstVerseIds, script);
  const search = useVerseSearch(query, { ...readOptions, limit: 5 });

  const size = ARABIC_SIZE_STEPS[DEFAULT_ARABIC_SIZE_STEP];
  const arabicStyle: TextStyle = {
    fontFamily: arabicFontFamily(script),
    fontSize: size,
    lineHeight: arabicLineHeight(script, size, width),
    textAlign: 'right',
    writingDirection: 'rtl',
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <SafeAreaView style={styles.root} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View>
            <Text variant="display">Quran corpus</Text>
            <Text variant="caption" style={styles.muted}>
              {`schema v${build.schemaVersion} · ${build.sourceCount} QUL sources · built ${build.builtAt.slice(0, 10)}`}
            </Text>
            <HeadingRule />
          </View>

          <Section title="Script">
            <View style={styles.row}>
              {ARABIC_SCRIPTS.map((option) => (
                <Chip
                  key={option}
                  label={option}
                  active={option === script}
                  onPress={() => settings.setScript(option)}
                />
              ))}
            </View>
            <Text variant="caption" style={styles.muted}>
              {`Rendered in ${arabicFontFamily(script)} — the face measured to cover this script.`}
            </Text>
          </Section>

          <Section title="Translations">
            <View style={styles.row}>
              {settings.available.map((source) => {
                const active = translationIds.includes(source.id);
                return (
                  <Chip
                    key={source.key}
                    label={`${source.language.toUpperCase()} · ${source.name}`}
                    active={active}
                    onPress={() => {
                      const keys = settings.translations.map((entry) => entry.key);
                      settings.setTranslationKeys(
                        active
                          ? keys.filter((key) => key !== source.key)
                          : [...keys, source.key]
                      );
                    }}
                  />
                );
              })}
            </View>
          </Section>

          <OrnamentDivider />

          <Section title={chapter ? `${chapter.id}. ${chapter.nameSimple}` : 'Surah'}>
            {chapter ? (
              <Text variant="caption" style={styles.muted}>
                {`${chapter.nameArabic} · ${chapter.versesCount} ayahs · ${chapter.revelationPlace} · revealed ${chapter.revelationOrder}`}
              </Text>
            ) : null}
            {fatihah.map((content) => (
              <AyahCard
                key={content.verse.id}
                content={content}
                arabicStyle={arabicStyle}
                sourceName={(id) =>
                  settings.available.find((source) => source.id === id)?.name ?? ''
                }
              />
            ))}
          </Section>

          <Section title="Word by word">
            <View style={styles.wordGrid}>
              {(words.get(firstVerseIds[0]) ?? [])
                .filter((word) => !word.isEndOfAyah && word.text !== '')
                .map((word) => (
                  <Panel key={word.id} lattice={false} style={styles.wordTile}>
                    <Text style={[arabicStyle, styles.wordArabic]}>{word.text}</Text>
                    <Text variant="caption">{word.transliteration ?? ''}</Text>
                    <Text variant="caption" style={styles.muted}>
                      {word.translation ?? ''}
                    </Text>
                  </Panel>
                ))}
            </View>
          </Section>

          <OrnamentDivider />

          <Section title="Search">
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="الصراط, mercy, 2:255…"
              placeholderTextColor={withAlpha(colors.baseContent, 0.4)}
              style={[
                styles.input,
                {
                  backgroundColor: colors.base200,
                  borderColor: colors.base300,
                  color: colors.baseContent,
                },
              ]}
            />
            <Text variant="caption" style={styles.muted}>
              {search.error
                ? search.error.message
                : search.isSearching
                  ? 'Searching…'
                  : search.results
                    ? `${search.results.total} ayahs match ${search.results.terms.join(' ')} in ${search.results.field}`
                    : `Folded FTS over ${build.searchScripts.length} script spellings.`}
            </Text>
            {search.results?.hits.map((content) => (
              <AyahCard
                key={content.verse.id}
                content={content}
                arabicStyle={arabicStyle}
                sourceName={(id) =>
                  settings.available.find((source) => source.id === id)?.name ?? ''
                }
              />
            ))}
          </Section>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function AyahCard({
  content,
  arabicStyle,
  sourceName,
}: {
  content: VerseContent;
  arabicStyle: TextStyle;
  sourceName: (sourceId: number) => string;
}) {
  const { verse, text, transliteration, translations } = content;

  return (
    <Panel lattice="edges" style={styles.ayah}>
      <View style={styles.ayahHead}>
        <StarBadge size={28}>
          <Text variant="caption" color="primaryContent">
            {verse.ayah}
          </Text>
        </StarBadge>
        <Text variant="caption" style={styles.muted}>
          {`${verse.verseKey} · juz ${verse.juz} · hizb ${verse.hizb}${verse.sajdah ? ` · sajdah (${verse.sajdah})` : ''}`}
        </Text>
      </View>
      <Text style={arabicStyle}>{text}</Text>
      {transliteration ? (
        <Text variant="caption" style={styles.muted}>
          {transliteration}
        </Text>
      ) : null}
      {translations.map((translation) => (
        <View key={translation.sourceId} style={styles.translation}>
          <Text variant="caption" color="secondary">
            {sourceName(translation.sourceId)}
          </Text>
          <Text variant="body">{translation.text}</Text>
        </View>
      ))}
    </Panel>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View>
      <Text variant="heading">{title}</Text>
      <HeadingRule />
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Text
      variant="label"
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? colors.primary : colors.base200,
          borderColor: active ? colors.primary : colors.base300,
          color: active ? colors.primaryContent : colors.baseContent,
        },
      ]}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.huge },
  muted: { opacity: 0.7 },
  sectionBody: { marginTop: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  ayah: { gap: spacing.md },
  ayahHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  translation: { gap: spacing.xs },
  wordGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  wordTile: { alignItems: 'center', gap: spacing.xs, padding: spacing.md },
  wordArabic: { textAlign: 'center' },
  input: {
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    ...textVariants.body,
  },
});
