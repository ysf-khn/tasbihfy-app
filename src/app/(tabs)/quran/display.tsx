import { Link } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import {
  DEFAULT_SPEED_INDEX,
  PLAYBACK_SPEEDS,
  useAudioSettings,
  type RepeatMode,
} from '@/audio/preferences';
import { useReciters } from '@/audio/reciters';
import { HeadingRule } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useDisplaySettings } from '@/quran/display';
import { useVerse } from '@/quran/hooks';
import { useLayoutSettings } from '@/quran/layout';
import { defaultScript, defaultTranslationKeys, useReadingSettings } from '@/quran/preferences';
import { ARABIC_SCRIPTS, type ArabicScript } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import {
  ARABIC_SIZE_STEPS,
  DEFAULT_ARABIC_SIZE_STEP,
  DEFAULT_TRANSLATION_SIZE_STEP,
  TRANSLATION_SIZE_STEPS,
  arabicFontFamily,
  arabicTextFeatures,
} from '@/theme/typography';

const SCRIPT_LABELS: Record<ArabicScript, string> = {
  uthmani: 'Uthmani',
  uthmani_simple: 'Uthmani — simple',
  imlaei: 'Imlaei',
  indopak: 'IndoPak',
};

type Tab = 'text' | 'display' | 'audio';

const TABS: { key: Tab; label: string }[] = [
  { key: 'text', label: 'Text' },
  { key: 'display', label: 'Display' },
  { key: 'audio', label: 'Audio' },
];

/**
 * The reader's settings drawer (spec §6.4: "Translations / Display / Audio
 * tabs, script picker with live previews, reset-to-defaults"), presented as a
 * modal so it opens from the surah index and from mid-surah without either
 * losing its place.
 *
 * The split between the tabs is the split the code already makes:
 *
 * - **Text** is everything that changes the *query* — script, translations, and
 *   which mushaf layout page mode uses. Change one and different rows come back
 *   from the database.
 * - **Display** is everything that changes only the *drawing* — sizes and
 *   toggles. Nothing here belongs in a `ReadOptions`, which is why
 *   `preferences.ts` and `display.ts` are two modules.
 * - **Audio** is how playback behaves, and the way to the downloads it needs.
 *
 * The script picker shows each script rendering the *same ayah*, which is the
 * only honest way to choose between them — the four differ in rasm, not just in
 * typeface, and a name tells a reader nothing. The sample is read from the
 * corpus rather than written here (§6.4: scripture is never a literal).
 */
export default function ReaderSettingsScreen() {
  const colors = useColors();
  const settings = useReadingSettings();
  const display = useDisplaySettings();
  const audio = useAudioSettings();
  const reciters = useReciters();
  const layout = useLayoutSettings();

  const [tab, setTab] = useState<Tab>('text');

  const selectedKeys = useMemo(
    () => new Set(settings.translations.map((source) => source.key)),
    [settings.translations]
  );

  function toggleTranslation(key: string) {
    const next = new Set(selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    // At least one translation always stays on: an ayah card with no
    // translation and no transliteration is a wall of script for most readers.
    if (next.size === 0) return;
    settings.setTranslationKeys(
      settings.available.filter((source) => next.has(source.key)).map((source) => source.key)
    );
  }

  function resetToDefaults() {
    settings.setScript(defaultScript());
    settings.setTranslationKeys(defaultTranslationKeys());
    display.setArabicSizeStep(DEFAULT_ARABIC_SIZE_STEP);
    display.setTranslationSizeStep(DEFAULT_TRANSLATION_SIZE_STEP);
    display.setShowTransliteration(false);
    display.setShowVerseNumbers(true);
    display.setShowWordByWord(false);
    // Back to the build's own default rather than to a name written down
    // here — which reciter that is depends on what was bundled.
    audio.setReciterKey(reciters.find((one) => one.isDefault)?.key ?? reciters[0]?.key ?? '');
    audio.setSpeedIndex(DEFAULT_SPEED_INDEX);
    audio.setRepeat('off');
    audio.setAutoScroll(true);
    audio.setWordHighlight(true);
    layout.setMode('translation');
  }

  return (
    <ScrollView style={{ backgroundColor: colors.base100 }} contentContainerStyle={styles.content}>
      <View style={styles.tabs}>
        {TABS.map((option) => {
          const active = option.key === tab;
          return (
            <Pressable
              key={option.key}
              onPress={() => setTab(option.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[
                styles.tab,
                {
                  borderColor: active ? colors.primary : colors.base300,
                  backgroundColor: active ? withAlpha(colors.primary, 0.1) : 'transparent',
                },
              ]}>
              <Text variant="label" style={{ color: active ? colors.primary : colors.baseContent }}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'text' ? (
        <>
          <Section title="Script">
            {ARABIC_SCRIPTS.map((script) => (
              <ScriptOption
                key={script}
                script={script}
                selected={settings.script === script}
                fontSize={display.arabicSize}
                onSelect={() => settings.setScript(script)}
              />
            ))}
          </Section>

          <Section title="Translations">
            {settings.available.map((source) => (
              <Option
                key={source.key}
                title={source.name}
                detail={source.language.toUpperCase()}
                selected={selectedKeys.has(source.key)}
                role="checkbox"
                onPress={() => toggleTranslation(source.key)}
              />
            ))}
          </Section>

          <Section title="Mushaf layout">
            {layout.available.length === 0 ? (
              <Text variant="caption" style={styles.muted}>
                No page layout is bundled in this build, so page mode is off. Page numbers, page
                navigation and per-page bookmarks all come from it.
              </Text>
            ) : (
              layout.available.map((option) => (
                <Option
                  key={option.key}
                  title={option.name}
                  detail={`${option.pagesCount} pages · ${option.linesPerPage} lines`}
                  selected={layout.layout?.key === option.key}
                  role="radio"
                  onPress={() => layout.setLayoutKey(option.key)}
                />
              ))
            )}
          </Section>
        </>
      ) : null}

      {tab === 'display' ? (
        <>
          <Section title="Size">
            <Stepper
              label="Arabic"
              steps={ARABIC_SIZE_STEPS}
              index={display.arabicSizeStep}
              onChange={display.setArabicSizeStep}
            />
            <Stepper
              label="Translation"
              steps={TRANSLATION_SIZE_STEPS}
              index={display.translationSizeStep}
              onChange={display.setTranslationSizeStep}
            />
            {layout.mode === 'page' ? (
              <Text variant="caption" style={styles.muted}>
                Page mode sets its own size from the page width, so the Arabic slider has no effect
                there.
              </Text>
            ) : null}
          </Section>

          <Section title="Show">
            <ToggleRow
              label="Transliteration"
              hint="Latin pronunciation under each ayah"
              value={display.showTransliteration}
              onChange={display.setShowTransliteration}
            />
            <ToggleRow
              label="Verse numbers"
              hint="The star marker beside each ayah"
              value={display.showVerseNumbers}
              onChange={display.setShowVerseNumbers}
            />
            <ToggleRow
              label="Word by word"
              hint="Each word with its gloss, in place of the running text"
              value={display.showWordByWord}
              onChange={display.setShowWordByWord}
            />
          </Section>
        </>
      ) : null}

      {tab === 'audio' ? (
        <>
          <Section title="Reciter">
            {reciters.map((reciter) => (
              <Option
                key={reciter.key}
                title={reciter.name}
                detail={`${reciter.nameArabic} · ${reciter.style}`}
                selected={audio.reciter?.key === reciter.key}
                role="radio"
                onPress={() => audio.setReciterKey(reciter.key)}
              />
            ))}
          </Section>

          <Section title="Playback">
            <Stepper
              label="Speed"
              steps={PLAYBACK_SPEEDS}
              index={audio.speedIndex}
              onChange={audio.setSpeedIndex}
              format={(value) => `${value}×`}
            />
            <View style={styles.repeat}>
              {(['off', 'verse', 'surah'] as RepeatMode[]).map((mode) => (
                <Pressable
                  key={mode}
                  onPress={() => audio.setRepeat(mode)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: audio.repeat === mode }}
                  style={[
                    styles.tab,
                    {
                      borderColor: audio.repeat === mode ? colors.primary : colors.base300,
                      backgroundColor:
                        audio.repeat === mode ? withAlpha(colors.primary, 0.1) : 'transparent',
                    },
                  ]}>
                  <Text
                    variant="caption"
                    style={{ color: audio.repeat === mode ? colors.primary : colors.baseContent }}>
                    {mode === 'off' ? 'No repeat' : mode === 'verse' ? 'Repeat ayah' : 'Repeat surah'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <ToggleRow
              label="Follow the recitation"
              hint="Scrolls to the ayah being recited"
              value={audio.autoScroll}
              onChange={audio.setAutoScroll}
            />
            <ToggleRow
              label="Highlight the word"
              hint="Uses the reciter's own word timings, downloaded or streamed"
              value={audio.wordHighlight}
              onChange={audio.setWordHighlight}
            />
          </Section>

          <Section title="Offline">
            <Text variant="caption" style={styles.muted}>
              Recitation streams when you are online and is kept as it plays, so a surah you have
              listened to is already offline. Download one to be certain of it.
            </Text>
            <Link href="/quran/downloads" asChild>
              <Pressable
                accessibilityRole="link"
                style={({ pressed }) => [
                  styles.link,
                  {
                    borderColor: colors.base300,
                    backgroundColor: pressed ? colors.base200 : 'transparent',
                  },
                ]}>
                <Text variant="label" style={{ color: colors.primary }}>
                  Downloads and storage
                </Text>
              </Pressable>
            </Link>
          </Section>
        </>
      ) : null}

      <Pressable
        onPress={resetToDefaults}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.reset,
          {
            borderColor: colors.base300,
            backgroundColor: pressed ? colors.base200 : 'transparent',
          },
        ]}>
        <Text variant="label" style={{ color: colors.primary }}>
          Reset to defaults
        </Text>
      </Pressable>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Text variant="heading">{title}</Text>
      <HeadingRule />
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Option({
  title,
  detail,
  selected,
  role,
  onPress,
}: {
  title: string;
  detail: string;
  selected: boolean;
  role: 'radio' | 'checkbox';
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected } : { checked: selected }}
      style={({ pressed }) => [
        styles.option,
        {
          borderColor: selected ? colors.primary : colors.base300,
          backgroundColor: pressed ? colors.base200 : 'transparent',
        },
      ]}>
      <View style={styles.optionCopy}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption" style={styles.muted}>
          {detail}
        </Text>
      </View>
      <Selected on={selected} />
    </Pressable>
  );
}

/** One script, rendering the basmala at the reader's own Arabic size. */
function ScriptOption({
  script,
  selected,
  fontSize,
  onSelect,
}: {
  script: ArabicScript;
  selected: boolean;
  fontSize: number;
  onSelect: () => void;
}) {
  const colors = useColors();
  const readOptions = useMemo(() => ({ script }), [script]);
  const sample = useVerse('1:1', readOptions);

  return (
    <Pressable
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.option,
        styles.scriptOption,
        {
          borderColor: selected ? colors.primary : colors.base300,
          backgroundColor: pressed ? colors.base200 : 'transparent',
        },
      ]}>
      <View style={styles.optionHead}>
        <Text variant="bodyStrong">{SCRIPT_LABELS[script]}</Text>
        <Selected on={selected} />
      </View>
      {sample ? (
        <Text
          style={{
            fontFamily: arabicFontFamily(script),
            // A little under the reading size: this is a sample, not the reader.
            fontSize: Math.round(fontSize * 0.8),
            lineHeight: Math.round(fontSize * 1.9),
            color: colors.baseContent,
            textAlign: 'right',
            writingDirection: 'rtl',
          }}
          {...arabicTextFeatures}>
          {sample.text}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Stepper({
  label,
  steps,
  index,
  onChange,
  format,
}: {
  label: string;
  steps: readonly number[];
  index: number;
  onChange: (next: number) => void;
  /** Defaults to rendering an "A" at the step's own size. */
  format?: (value: number) => string;
}) {
  const colors = useColors();
  return (
    <View style={styles.stepper}>
      <Text variant="label">{label}</Text>
      <View style={styles.pills}>
        {steps.map((value, step) => {
          const active = step === index;
          return (
            <Pressable
              key={value}
              onPress={() => onChange(step)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label} ${format ? format(value) : `${step + 1} of ${steps.length}`}`}
              style={[
                styles.pill,
                {
                  backgroundColor: active ? colors.primary : colors.base200,
                  borderColor: colors.base300,
                },
              ]}>
              {/* Without a format, the pill's own label is set at its size, so
                  the scale is legible as a scale rather than as five numbers. */}
              <Text
                style={{
                  fontSize: format ? 12 : Math.max(11, Math.round(value * 0.6)),
                  color: active ? colors.primaryContent : colors.baseContent,
                }}>
                {format ? format(value) : 'A'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.toggle}>
      <View style={styles.optionCopy}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="caption" style={styles.muted}>
          {hint}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityLabel={label}
        trackColor={{ true: colors.primary, false: colors.base300 }}
        thumbColor={colors.base100}
      />
    </View>
  );
}

function Selected({ on }: { on: boolean }) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.check,
        {
          borderColor: on ? colors.primary : colors.base300,
          backgroundColor: on ? colors.primary : 'transparent',
        },
      ]}>
      {on ? (
        <Text style={{ color: colors.primaryContent, fontSize: 13, lineHeight: 16 }}>✓</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xxl, paddingBottom: spacing.huge },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionBody: { marginTop: spacing.lg, gap: spacing.md },
  muted: { opacity: 0.65 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scriptOption: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm },
  optionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionCopy: { flex: 1, gap: 2 },
  stepper: { gap: spacing.sm },
  pills: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  pill: {
    minWidth: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeat: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  link: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reset: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
