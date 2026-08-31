import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMMKVString } from 'react-native-mmkv';

import { HeadingRule } from '@/components/geometry/ornaments';
import { TafsirText } from '@/components/quran/tafsir-text';
import { Text } from '@/components/ui/text';
import {
  buildTafsirPack,
  findTafsir,
  getTafsir,
  isBusy,
  tafsirCoverage,
  tafsirPackExists,
  tafsirPackId,
  TAFSIRS,
  usePackManager,
  usePackProgress,
  type TafsirSource,
} from '@/packs';
import { useVerse } from '@/quran/hooks';
import { useDisplaySettings } from '@/quran/display';
import { useReadingSettings } from '@/quran/preferences';
import { kv, KV_KEYS } from '@/storage/kv';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures } from '@/theme/typography';

/**
 * The tafsir viewer (spec §6.4: "tafsir viewer, switchable source").
 *
 * A tafsir is a **downloadable pack** (§4.3) and this screen is where that
 * becomes visible rather than being hidden behind a settings page: the ayah is
 * on screen with its commentary if the pack is there, and with the reason it is
 * not plus one button if it is not. §9's rule about skeletons applies exactly —
 * this is the one place in the reader where a download genuinely is pending.
 *
 * A partly downloaded pack is a working pack for the surahs it has, which is
 * why the download is per surah and why this screen reports coverage rather
 * than a binary.
 */
export default function TafsirScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ verse?: string }>();
  const verseKey = params.verse ?? '1:1';

  const { script } = useReadingSettings();
  const display = useDisplaySettings();
  const readOptions = useMemo(() => ({ script }), [script]);
  const content = useVerse(verseKey, readOptions);

  const [storedSlug, setStoredSlug] = useMMKVString(KV_KEYS.tafsirDefault, kv);
  const source = findTafsir(storedSlug) ?? TAFSIRS[0];

  const manager = usePackManager();
  const progress = usePackProgress(tafsirPackId(source.slug));

  // Re-read when the download finishes: the pack is a file, not a reactive
  // store, so the manager's status is the only signal there is.
  const text = useMemo(
    () => (tafsirPackExists(source.slug) ? getTafsir(source.slug, verseKey) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `progress.status` is the signal that the file on disk changed.
    [source.slug, verseKey, progress.status, progress.fraction]
  );

  return (
    <ScrollView
      style={{ backgroundColor: colors.base100 }}
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: `Tafsir · ${verseKey}` }} />

      {content ? (
        <View style={[styles.ayah, { borderColor: colors.base300 }]}>
          <Text
            style={{
              fontFamily: arabicFontFamily(script),
              fontSize: Math.round(display.arabicSize * 0.85),
              lineHeight: Math.round(display.arabicSize * 1.9),
              color: colors.baseContent,
              textAlign: 'right',
              writingDirection: 'rtl',
            }}
            {...arabicTextFeatures}>
            {content.text}
          </Text>
        </View>
      ) : null}

      <View>
        <Text variant="heading">{source.name}</Text>
        <Text variant="caption" style={styles.muted}>
          {source.author}
        </Text>
        <HeadingRule />
      </View>

      {text ? (
        <TafsirText html={text} size={display.translationSize} direction={source.direction} />
      ) : (
        <PackPrompt
          source={source}
          status={progress.status}
          fraction={progress.fraction}
          message={progress.message}
          waitingForWifi={manager.waitingForWifi}
          onDownload={() =>
            manager.start({
              id: tafsirPackId(source.slug),
              kind: 'tafsir',
              run: (context) => buildTafsirPack(source, context),
            })
          }
          onPause={() => manager.pause(tafsirPackId(source.slug))}
        />
      )}

      <View>
        <Text variant="heading">Other tafsirs</Text>
        <HeadingRule />
        <View style={styles.sources}>
          {TAFSIRS.map((option) => {
            const selected = option.slug === source.slug;
            const coverage = tafsirCoverage(option.slug);
            return (
              <Pressable
                key={option.slug}
                onPress={() => setStoredSlug(option.slug)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.option,
                  {
                    borderColor: selected ? colors.primary : colors.base300,
                    backgroundColor: pressed ? colors.base200 : 'transparent',
                  },
                ]}>
                <View style={styles.optionCopy}>
                  <Text variant="bodyStrong">{option.name}</Text>
                  <Text variant="caption" style={styles.muted}>
                    {coverage.surahs === 0
                      ? `${option.author} · not downloaded`
                      : coverage.surahs === 114
                        ? `${option.author} · on this device`
                        : `${option.author} · ${coverage.surahs} of 114 surahs`}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

/**
 * The one honest skeleton in the reader (§9): a download really is pending.
 * The copy says what is missing and what pressing the button will cost.
 */
function PackPrompt({
  source,
  status,
  fraction,
  message,
  waitingForWifi,
  onDownload,
  onPause,
}: {
  source: TafsirSource;
  status: ReturnType<typeof usePackProgress>['status'];
  fraction: number;
  message: string | null;
  waitingForWifi: boolean;
  onDownload: () => void;
  onPause: () => void;
}) {
  const colors = useColors();
  const busy = isBusy(status);

  return (
    <View style={[styles.prompt, { borderColor: colors.base300 }]}>
      <Text variant="body">
        {busy
          ? `Downloading ${source.name} — ${Math.round(fraction * 114)} of 114 surahs.`
          : status === 'failed'
            ? (message ?? 'That download stopped part way. What arrived is kept.')
            : `${source.name} isn’t on this device yet. It is about ${Math.round(
                source.approximateBytes / 1024 / 1024
              )} MB, and it stays offline once it is here.`}
      </Text>

      {busy ? (
        <View style={[styles.track, { backgroundColor: colors.base300 }]}>
          <View
            style={[
              styles.fill,
              { backgroundColor: colors.primary, width: `${Math.round(fraction * 100)}%` },
            ]}
          />
        </View>
      ) : null}

      {waitingForWifi && busy ? (
        <Text variant="caption" style={styles.muted}>
          Waiting for Wi‑Fi. It will carry on by itself.
        </Text>
      ) : null}

      <Pressable
        onPress={busy ? onPause : onDownload}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: pressed ? withAlpha(colors.primary, 0.85) : colors.primary,
          },
        ]}>
        <Text variant="label" style={{ color: colors.primaryContent }}>
          {busy ? 'Pause' : status === 'failed' ? 'Try again' : 'Download'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xxl, paddingBottom: spacing.huge },
  ayah: {
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  muted: { opacity: 0.65 },
  sources: { marginTop: spacing.lg, gap: spacing.sm },
  option: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  optionCopy: { gap: 2 },
  prompt: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  track: { height: 4, borderRadius: radii.pill, overflow: 'hidden' },
  fill: { height: 4, borderRadius: radii.pill },
  button: {
    alignSelf: 'flex-start',
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
  },
});
