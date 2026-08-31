import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { StarBadge } from '@/components/geometry/star-badge';
import { Text } from '@/components/ui/text';
import { toArabicNumerals } from '@/quran/numerals';
import type { TranslationSource, VerseContent } from '@/quran/types';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/**
 * The verse action sheet (spec §6.4: "verse actions on long-press — play from
 * here, bookmark, share, tafsir, copy — as a native context sheet").
 *
 * Two things about it are deliberate:
 *
 * - **Long-press, not a row of icons.** An ayah card already carries a number,
 *   a script, up to four translations and a transliteration; five permanent
 *   buttons under each one would make the reader a control panel. The gesture
 *   costs discoverability, which the first-run hint on the reader pays back.
 * - **"Open in reader" is always here**, even in the translation view where it
 *   is a no-op — §6.11 makes it a hard requirement of page mode, where nothing
 *   on the page is real text, and a sheet whose contents move between the two
 *   views would be two sheets.
 *
 * Copy takes the ayah, its reference and the chosen translations, because an
 * ayah pasted without its reference is an unsourced quotation of scripture.
 */

export interface VerseActionsProps {
  content: VerseContent | null;
  translations: readonly TranslationSource[];
  bookmarked: boolean;
  onClose: () => void;
  onPlay: () => void;
  onToggleBookmark: () => void;
}

export function VerseActions({
  content,
  translations,
  bookmarked,
  onClose,
  onPlay,
  onToggleBookmark,
}: VerseActionsProps) {
  const colors = useColors();
  const router = useRouter();

  if (!content) return null;
  const { verse } = content;

  const copy = async () => {
    const lines = [
      content.text,
      ...content.translations.map((translation) => {
        const source = translations.find((item) => item.id === translation.sourceId);
        return source ? `${translation.text}\n— ${source.name}` : translation.text;
      }),
      `Qur’an ${verse.verseKey}`,
    ];
    await Clipboard.setStringAsync(lines.join('\n\n'));
    onClose();
  };

  const go = (pathname: string) => {
    onClose();
    router.push({ pathname, params: { verse: verse.verseKey } });
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent>
      <Pressable
        style={[styles.scrim, { backgroundColor: withAlpha(colors.neutral, 0.45) }]}
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
      />
      <View style={[styles.sheet, { backgroundColor: colors.base100, borderColor: colors.base300 }]}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.base300 }]} />
        </View>

        <View style={styles.header}>
          <StarBadge size={30} fill={colors.base200} outline>
            <Text
              style={{
                fontFamily: fontFamily.naskh,
                fontSize: verse.ayah > 99 ? 10 : 12,
                color: colors.primary,
              }}>
              {toArabicNumerals(verse.ayah)}
            </Text>
          </StarBadge>
          <View style={styles.headerCopy}>
            <Text variant="bodyStrong">Ayah {verse.verseKey}</Text>
            <Text variant="caption" style={styles.muted}>
              Juz {verse.juz} · Hizb {verse.hizb}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.actions}>
          <Action label="Play from here" hint="Recites on to the end of the surah" onPress={onPlay} />
          <Action
            label={bookmarked ? 'Remove bookmark' : 'Bookmark'}
            hint={bookmarked ? 'It stays in your reading history either way' : 'Saved to Bookmarks'}
            onPress={() => {
              onToggleBookmark();
              onClose();
            }}
          />
          <Action label="Tafsir" hint="Commentary on this ayah" onPress={() => go('/quran/tafsir')} />
          <Action label="Share as a card" hint="An image with the ayah and its translation" onPress={() => go('/quran/share')} />
          <Action label="Copy" hint="Arabic, translation and reference" onPress={copy} />
        </ScrollView>
      </View>
    </Modal>
  );
}

function Action({
  label,
  hint,
  onPress,
}: {
  label: string;
  hint: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { borderColor: colors.base300, backgroundColor: pressed ? colors.base200 : 'transparent' },
      ]}>
      <Text variant="bodyStrong">{label}</Text>
      <Text variant="caption" style={styles.muted}>
        {hint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '80%',
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.xxxl,
  },
  handleRow: { alignItems: 'center', paddingTop: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: radii.pill },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  headerCopy: { flex: 1, gap: 2 },
  actions: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  action: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 2,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  muted: { opacity: 0.65 },
});
