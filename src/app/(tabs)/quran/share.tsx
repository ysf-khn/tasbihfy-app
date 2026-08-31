import * as Sharing from 'expo-sharing';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { GoldFrame } from '@/components/geometry/ornaments';
import { Lattice } from '@/components/geometry/lattice';
import { StarBadge } from '@/components/geometry/star-badge';
import { Text } from '@/components/ui/text';
import { useDisplaySettings } from '@/quran/display';
import { useChapter, useVerse } from '@/quran/hooks';
import { toArabicNumerals } from '@/quran/numerals';
import { useReadingSettings } from '@/quran/preferences';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { arabicFontFamily, arabicTextFeatures, fontFamily } from '@/theme/typography';

/**
 * Ayah share cards (spec §6.4).
 *
 * The card is the app's design language rather than a screenshot of it: the
 * evergreen ground of §5.1, the rub el hizb lattice, the gold double frame and
 * the star-8 ayah marker. It is drawn on screen at the size it will be shared
 * at and captured with `react-native-view-shot`, so what is shared is exactly
 * what was previewed.
 *
 * **The reference is part of the card, not an option.** An ayah travelling
 * without its surah and number is an unsourced quotation of scripture, and the
 * one thing a share card must never do is make that easy.
 *
 * The script and translation follow the reader's own settings, so a card looks
 * like the app the person who made it reads.
 */
export default function ShareScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ verse?: string }>();
  const verseKey = params.verse ?? '1:1';

  const { script, translations, translationIds } = useReadingSettings();
  const display = useDisplaySettings();
  const readOptions = useMemo(
    () => ({ script, translations: translationIds }),
    [script, translationIds]
  );

  const content = useVerse(verseKey, readOptions);
  const chapter = useChapter(content?.verse.surah ?? 0);

  const [showTranslation, setShowTranslation] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<View>(null);

  const share = async () => {
    setBusy(true);
    setError(null);
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1 });
      if (!(await Sharing.isAvailableAsync())) {
        setError('There is nowhere to share to on this device.');
        return;
      }
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png' });
    } catch {
      // §9's tone: what happened, not the exception.
      setError('The card could not be made just now. Try once more.');
    } finally {
      setBusy(false);
    }
  };

  if (!content || !chapter) return null;
  const translation = content.translations[0];
  const source = translations.find((item) => item.id === translation?.sourceId);

  return (
    <ScrollView
      style={{ backgroundColor: colors.base100 }}
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ headerShown: true, title: 'Share' }} />

      <View collapsable={false} ref={cardRef} style={[styles.card, { backgroundColor: colors.neutral }]}>
        <Lattice color={colors.neutralContent} fade="default" density="normal" />
        <GoldFrame style={styles.frame}>
          <View style={styles.cardBody}>
            <Text
              style={{
                fontFamily: arabicFontFamily(script),
                fontSize: display.arabicSize,
                lineHeight: Math.round(display.arabicSize * (script === 'indopak' ? 2.5 : 2.1)),
                color: colors.neutralContent,
                textAlign: 'center',
                writingDirection: 'rtl',
              }}
              {...arabicTextFeatures}>
              {content.text}
            </Text>

            {showTranslation && translation ? (
              <Text
                style={{
                  fontFamily: source?.direction === 'rtl' ? fontFamily.naskh : fontFamily.regular,
                  fontSize: display.translationSize,
                  lineHeight: Math.round(display.translationSize * 1.6),
                  color: withAlpha(colors.neutralContent, 0.86),
                  textAlign: 'center',
                }}>
                {translation.text}
              </Text>
            ) : null}

            <View style={styles.reference}>
              <StarBadge size={26} fill={withAlpha(colors.neutralContent, 0.12)} outline>
                <Text
                  style={{
                    fontFamily: fontFamily.naskh,
                    fontSize: content.verse.ayah > 99 ? 9 : 11,
                    color: colors.secondary,
                  }}>
                  {toArabicNumerals(content.verse.ayah)}
                </Text>
              </StarBadge>
              <Text variant="caption" style={{ color: withAlpha(colors.neutralContent, 0.8) }}>
                {chapter.nameSimple} · {content.verse.verseKey}
                {source ? ` · ${source.name}` : ''}
              </Text>
            </View>
          </View>
        </GoldFrame>
      </View>

      <View style={styles.controls}>
        <Pressable
          onPress={() => setShowTranslation(!showTranslation)}
          accessibilityRole="switch"
          accessibilityState={{ checked: showTranslation }}
          style={({ pressed }) => [
            styles.toggle,
            {
              borderColor: showTranslation ? colors.primary : colors.base300,
              backgroundColor: pressed ? colors.base200 : 'transparent',
            },
          ]}>
          <Text variant="label" style={{ color: showTranslation ? colors.primary : colors.baseContent }}>
            Translation
          </Text>
        </Pressable>

        <Pressable
          onPress={share}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.share,
            { backgroundColor: pressed || busy ? withAlpha(colors.primary, 0.85) : colors.primary },
          ]}>
          <Text variant="label" style={{ color: colors.primaryContent }}>
            {busy ? 'Preparing…' : 'Share'}
          </Text>
        </Pressable>
      </View>

      {error ? (
        <Text variant="caption" style={{ color: colors.error }}>
          {error}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.huge },
  card: { borderRadius: radii.card, overflow: 'hidden' },
  frame: { margin: spacing.md, borderWidth: 1 },
  cardBody: { padding: spacing.xxl, gap: spacing.xl },
  reference: { alignItems: 'center', gap: spacing.sm },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  toggle: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  share: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
});
