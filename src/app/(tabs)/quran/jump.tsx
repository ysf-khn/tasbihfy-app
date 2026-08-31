import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { useDivisionIndex, usePageFirstVerse } from '@/quran/hooks';
import { useLayoutSettings } from '@/quran/layout';
import { resolveReference } from '@/quran/queries';
import type { DivisionKind } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { textVariants } from '@/theme/typography';

type Tab = DivisionKind | 'page';

/**
 * The jump drawer (spec §6.4: "juz/hizb/page navigation in the jump drawer,
 * plus a go-to-ayah quick input").
 *
 * **Page is a tab here only when a layout is bundled** (§6.11 stage 1). That is
 * the whole visible difference stage 1 makes to navigation, and it is a real
 * one: "page 302" is how most people describe where they are in the mushaf, and
 * without a layout the app genuinely does not know what page anything is on.
 *
 * The go-to input resolves against the corpus before navigating, so `2:300` —
 * which is not an ayah — says so instead of opening an empty screen.
 */
export default function JumpScreen() {
  const colors = useColors();
  const router = useRouter();
  const db = useQuranDb();
  const layout = useLayoutSettings();

  const [tab, setTab] = useState<Tab>('juz');
  const [reference, setReference] = useState('');

  const tabs = useMemo<{ key: Tab; label: string }[]>(
    () => [
      { key: 'juz', label: 'Juz' },
      { key: 'hizb', label: 'Hizb' },
      { key: 'rub', label: 'Rub' },
      ...(layout.canReadPages ? [{ key: 'page' as Tab, label: 'Page' }] : []),
    ],
    [layout.canReadPages]
  );

  const divisions = useDivisionIndex(tab === 'page' ? 'juz' : tab);
  const resolved = reference.trim() === '' ? null : resolveReference(db, reference);

  const open = (surah: number, ayah: number) => {
    router.dismissTo?.('/quran');
    router.push({ pathname: '/quran/[surah]', params: { surah, ayah } });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Go to' }} />

      <View style={styles.head}>
        <TextInput
          value={reference}
          onChangeText={setReference}
          placeholder="2:255, or 2 for a whole surah"
          placeholderTextColor={withAlpha(colors.baseContent, 0.45)}
          autoCorrect={false}
          keyboardType="numbers-and-punctuation"
          onSubmitEditing={() => {
            if (!resolved) return;
            if (resolved.kind === 'verse') open(resolved.verse.surah, resolved.verse.ayah);
            else open(resolved.chapter.id, 1);
          }}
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
        {reference.trim() !== '' ? (
          <Text variant="caption" style={styles.muted}>
            {resolved
              ? resolved.kind === 'verse'
                ? `Ayah ${resolved.verse.verseKey} · juz ${resolved.verse.juz}`
                : `${resolved.chapter.nameSimple} · ${resolved.chapter.versesCount} ayahs`
              : 'No ayah has that reference.'}
          </Text>
        ) : null}

        <View style={styles.tabs}>
          {tabs.map((option) => {
            const active = option.key === tab;
            return (
              <Pressable
                key={option.key}
                onPress={() => setTab(option.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.primary : colors.base300,
                    backgroundColor: active ? withAlpha(colors.primary, 0.1) : 'transparent',
                  },
                ]}>
                <Text
                  variant="caption"
                  style={{ color: active ? colors.primary : colors.baseContent }}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {tab === 'page' && layout.layout ? (
        <PageList pagesCount={layout.layout.pagesCount} layoutId={layout.layout.id} onOpen={open} />
      ) : (
        <FlatList
          data={divisions}
          keyExtractor={(entry) => `${entry.kind}-${entry.number}`}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Row
              title={`${labelFor(item.kind)} ${item.number}`}
              detail={`${item.surahName} · ${item.verseKey}`}
              onPress={() => open(item.surah, item.ayah)}
            />
          )}
        />
      )}
    </View>
  );
}

function labelFor(kind: DivisionKind): string {
  return kind === 'juz' ? 'Juz' : kind === 'hizb' ? 'Hizb' : kind === 'rub' ? 'Rub' : kind;
}

/**
 * Pages are a flat range rather than an index of starts, because there is
 * nothing to name them by: a page is a page. The list is virtualised, so 604
 * rows cost what fifteen do.
 */
function PageList({
  pagesCount,
  layoutId,
  onOpen,
}: {
  pagesCount: number;
  layoutId: number;
  onOpen: (surah: number, ayah: number) => void;
}) {
  const pages = useMemo(
    () => Array.from({ length: pagesCount }, (_, index) => index + 1),
    [pagesCount]
  );

  return (
    <FlatList
      data={pages}
      keyExtractor={(page) => String(page)}
      contentContainerStyle={styles.list}
      renderItem={({ item }) => <PageRow page={item} layoutId={layoutId} onOpen={onOpen} />}
    />
  );
}

function PageRow({
  page,
  layoutId,
  onOpen,
}: {
  page: number;
  layoutId: number;
  onOpen: (surah: number, ayah: number) => void;
}) {
  const verse = usePageFirstVerse(layoutId, page);
  return (
    <Row
      title={`Page ${page}`}
      detail={verse ? `Starts at ${verse.verseKey} · juz ${verse.juz}` : ''}
      onPress={() => verse && onOpen(verse.surah, verse.ayah)}
    />
  );
}

function Row({
  title,
  detail,
  onPress,
}: {
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${detail}`}
      style={({ pressed }) => [
        styles.row,
        { borderColor: colors.base300, backgroundColor: pressed ? colors.base200 : 'transparent' },
      ]}>
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="caption" style={styles.muted}>
        {detail}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  head: { padding: spacing.lg, gap: spacing.md },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.huge, gap: spacing.sm },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 2,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  muted: { opacity: 0.65 },
});
