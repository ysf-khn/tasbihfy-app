import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { HeadingRule } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily, textVariants } from '@/theme/typography';
import { useUserDb } from '@/user/db';
import { createDhikr, deleteDhikr, updateDhikr } from '@/user/dhikrs';
import { useDhikr } from '@/user/hooks';

/** The counts people actually keep, offered so the target is one tap (§6.3). */
const COMMON_TARGETS = [11, 33, 34, 66, 99, 100, 313, 1000];

/**
 * Create or edit a saved dhikr (spec §6.3's "saved dhikrs with
 * Arabic/transliteration/target").
 *
 * A modal route, like the reader's display sheet, so it opens from the list or
 * from mid-count without either losing its place.
 *
 * Only a name and a target are required. Arabic, transliteration and meaning
 * are optional because the most common thing a user adds is a personal wird
 * they already know by heart, and demanding they type Arabic on a phone
 * keyboard to save it would be the app getting in the way.
 *
 * **Deleting is a tombstone**, not a removal: every sitting counted with this
 * dhikr stays in the ledger, and the copy says so. §6.7 counts what the user
 * did, so nothing here can un-count it.
 */
export default function EditDhikrScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useDhikr(id ?? null);
  const db = useUserDb();
  const router = useRouter();
  const colors = useColors();

  const [name, setName] = useState(existing?.name ?? '');
  const [arabic, setArabic] = useState(existing?.arabic ?? '');
  const [transliteration, setTransliteration] = useState(existing?.transliteration ?? '');
  const [translation, setTranslation] = useState(existing?.translation ?? '');
  const [target, setTarget] = useState(String(existing?.target ?? 33));

  const parsedTarget = Number.parseInt(target, 10);
  const canSave = name.trim().length > 0 && Number.isFinite(parsedTarget) && parsedTarget > 0;

  function save() {
    if (!canSave) return;
    const fields = {
      name,
      arabic: arabic.trim() || null,
      transliteration: transliteration.trim() || null,
      translation: translation.trim() || null,
      target: parsedTarget,
    };

    if (existing) updateDhikr(db, existing.id, fields);
    else createDhikr(db, fields);
    router.back();
  }

  function remove() {
    if (!existing) return;
    deleteDhikr(db, existing.id);
    // Back twice: the counter for this dhikr is usually the screen underneath,
    // and it would render its own "no longer saved" notice.
    router.dismissTo('/dhikr');
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Field label="Name" value={name} onChangeText={setName} placeholder="SubhanAllah" autoFocus={!existing} />

      <View style={styles.section}>
        <Text variant="heading">Target</Text>
        <HeadingRule />
        <View style={styles.targets}>
          {COMMON_TARGETS.map((value) => {
            const active = parsedTarget === value;
            return (
              <Pressable
                key={value}
                onPress={() => setTarget(String(value))}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.primary : colors.base300,
                    backgroundColor: active ? colors.base200 : 'transparent',
                  },
                ]}>
                <Text variant="label" color={active ? 'primary' : 'baseContent'}>
                  {value}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          value={target}
          onChangeText={setTarget}
          keyboardType="number-pad"
          style={[styles.input, { borderColor: colors.base300, color: colors.baseContent }]}
        />
      </View>

      <Field
        label="Arabic"
        value={arabic}
        onChangeText={setArabic}
        placeholder="Optional"
        arabic
      />
      <Field
        label="Transliteration"
        value={transliteration}
        onChangeText={setTransliteration}
        placeholder="Optional"
      />
      <Field
        label="Meaning"
        value={translation}
        onChangeText={setTranslation}
        placeholder="Optional"
      />

      <Pressable
        onPress={save}
        disabled={!canSave}
        style={[
          styles.save,
          { backgroundColor: colors.primary, opacity: canSave ? 1 : 0.4 },
        ]}>
        <Text variant="bodyStrong" color="primaryContent">
          {existing ? 'Save changes' : 'Save dhikr'}
        </Text>
      </Pressable>

      {existing ? (
        <Pressable onPress={remove} style={styles.delete}>
          <Text variant="label" color="error">
            Delete this dhikr
          </Text>
          <Text variant="caption" style={styles.muted}>
            Everything you have already counted with it stays in your history.
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  arabic = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  arabic?: boolean;
  autoFocus?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text variant="heading">{label}</Text>
      <HeadingRule />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.base300}
        autoFocus={autoFocus}
        // Arabic input is right-to-left and wants the script's own face at a
        // size it can actually be checked at.
        style={[
          styles.input,
          arabic && styles.arabicInput,
          { borderColor: colors.base300, color: colors.baseContent },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.huge },
  section: { gap: spacing.xs },
  muted: { opacity: 0.7 },
  input: {
    ...textVariants.body,
    minHeight: MIN_TOUCH_TARGET,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.field,
  },
  arabicInput: {
    fontFamily: fontFamily.naskh,
    fontSize: 26,
    lineHeight: 48,
    minHeight: 64,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  targets: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  save: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.field,
  },
  delete: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.md },
});
