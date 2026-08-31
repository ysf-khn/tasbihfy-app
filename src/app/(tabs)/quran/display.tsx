import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { HeadingRule } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useDisplaySettings } from '@/quran/display';
import { useVerse } from '@/quran/hooks';
import {
  defaultScript,
  defaultTranslationKeys,
  useReadingSettings,
} from '@/quran/preferences';
import { ARABIC_SCRIPTS, type ArabicScript } from '@/quran/types';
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

/**
 * The reader's display sheet (spec §6.4's settings drawer, presented as a
 * modal so it can open from the index or from mid-surah).
 *
 * The script picker shows each script rendering the *same ayah*, which is the
 * only honest way to choose between them — the four differ in rasm, not just in
 * typeface, and a name tells a reader nothing. The sample is read from the
 * corpus rather than written here, for the reason given in the reader.
 *
 * Audio settings are the third section this drawer eventually has (§6.4). There
 * is no audio yet, so there is no empty tab pretending otherwise.
 */
export default function DisplayScreen() {
  const colors = useColors();
  const settings = useReadingSettings();
  const display = useDisplaySettings();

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
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.base100 }}
      contentContainerStyle={styles.content}>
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

      <Section title="Translations">
        {settings.available.map((source) => {
          const selected = selectedKeys.has(source.key);
          return (
            <Pressable
              key={source.key}
              onPress={() => toggleTranslation(source.key)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: selected ? colors.primary : colors.base300,
                  backgroundColor: pressed ? colors.base200 : 'transparent',
                },
              ]}>
              <View style={styles.optionCopy}>
                <Text variant="bodyStrong">{source.name}</Text>
                <Text variant="caption" style={styles.muted}>
                  {source.language.toUpperCase()}
                </Text>
              </View>
              <Selected on={selected} />
            </Pressable>
          );
        })}
      </Section>

      <Pressable
        onPress={resetToDefaults}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.reset,
          { borderColor: colors.base300, backgroundColor: pressed ? colors.base200 : 'transparent' },
        ]}>
        <Text variant="label" style={{ color: colors.primary }}>
          Reset to defaults
        </Text>
      </Pressable>
    </ScrollView>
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
}: {
  label: string;
  steps: readonly number[];
  index: number;
  onChange: (next: number) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.stepper}>
      <Text variant="label">{label}</Text>
      <View style={styles.pills}>
        {steps.map((size, step) => {
          const active = step === index;
          return (
            <Pressable
              key={size}
              onPress={() => onChange(step)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label} size ${step + 1} of ${steps.length}`}
              style={[
                styles.pill,
                {
                  backgroundColor: active ? colors.primary : colors.base200,
                  borderColor: colors.base300,
                },
              ]}>
              {/* The pill's own label is set at its size, so the scale is legible
                  as a scale rather than as five numbers. */}
              <Text
                style={{
                  fontSize: Math.max(11, Math.round(size * 0.6)),
                  color: active ? colors.primaryContent : colors.baseContent,
                }}>
                A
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
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  reset: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
