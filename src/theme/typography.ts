/**
 * Typography (spec §5.2).
 *
 * Fonts are registered at runtime via `useFonts` in the root layout rather than
 * the expo-font config plugin: the plugin derives the iOS family name from the
 * font file itself, which does not always match the file name, while runtime
 * registration binds the exact keys below on both platforms.
 */

/** Keys passed to `useFonts` — see `src/theme/fonts.ts`. */
export const fontFamily = {
  /** Latin UI text — Bricolage Grotesque */
  regular: 'Bricolage-Regular',
  medium: 'Bricolage-Medium',
  semibold: 'Bricolage-SemiBold',
  bold: 'Bricolage-Bold',

  /**
   * KFGQPC HAFS Uthmanic Script v2.2, from QUL. Maps every codepoint the
   * uthmani and uthmani_simple texts use, and nothing else needs to.
   *
   * It does NOT map U+0622 (آ), which the imlaei text uses 1,511 times across
   * 1,286 ayahs — so imlaei must not be rendered with this face.
   */
  uthmani: 'UthmanicHafs',

  /**
   * Amiri — the imlaei/standard orthography, display Arabic, and verse-number
   * badges even inside IndoPak text (IndoPak numerals are too thin and too
   * tall-lined to read at badge size). Verified to cover the imlaei,
   * uthmani and uthmani_simple texts completely.
   */
  naskh: 'Amiri-Regular',
  naskhBold: 'Amiri-Bold',

  /**
   * IndoPak Nastaleeq (QUL font/242), Hanafi waqf-lazmi variant. NOT
   * interchangeable with a generic Arabic font: IndoPak encodes its waqf signs
   * and the end-of-ayah ornament in the Private Use Area (U+E000–U+E0FF). Amiri
   * leaves 9 of the PUA codepoints our IndoPak text actually uses unmapped —
   * measured, not assumed — and would render them as tofu.
   *
   * Its metrics confirm the Nastaleeq style and justify the extra leading
   * below: a natural line height of 2.11 em against 1.76 em for both naskh
   * faces here, and a GPOS table four times the size of its GSUB, which is the
   * signature of a cursively positioned script rather than a ligature-stacked
   * one.
   */
  indopak: 'IndoPak',
} as const;

/** The IndoPak text has a font that maps its Private Use Area glyphs. */
export const hasIndopakFont = true;

/** Latin UI text scale. */
export const textVariants = {
  display: { fontFamily: fontFamily.bold, fontSize: 28, lineHeight: 34 },
  title: { fontFamily: fontFamily.semibold, fontSize: 22, lineHeight: 28 },
  heading: { fontFamily: fontFamily.semibold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 16 },
} as const;

export type TextVariant = keyof typeof textVariants;

/** Arabic size slider — 5 steps, default large (spec §5.2). */
export const ARABIC_SIZE_STEPS = [22, 26, 30, 36, 42] as const;
export const DEFAULT_ARABIC_SIZE_STEP = 3;

/** Translation size slider — 5 steps. */
export const TRANSLATION_SIZE_STEPS = [13, 15, 17, 19, 21] as const;
export const DEFAULT_TRANSLATION_SIZE_STEP = 2;

/** Line-height multipliers. Nastaleeq slopes downward and needs extra leading. */
export const LINE_HEIGHT_NASKH = 2.2;
export const LINE_HEIGHT_NASTALEEQ = 2.6;
export const LINE_HEIGHT_NASTALEEQ_SMALL = 2.4;
/** Below this width, Nastaleeq drops to the tighter leading. */
export const SMALL_SCREEN_WIDTH = 380;

export type ArabicScript = 'uthmani' | 'uthmani_simple' | 'imlaei' | 'indopak';

/**
 * Which face renders which script. Chosen from measured glyph coverage against
 * the actual text in `assets/db/quran.db`, not from the font names.
 */
export function arabicFontFamily(script: ArabicScript): string {
  switch (script) {
    case 'uthmani':
    case 'uthmani_simple':
      return fontFamily.uthmani;
    case 'indopak':
      return fontFamily.indopak;
    case 'imlaei':
      return fontFamily.naskh;
  }
}

export function arabicLineHeight(
  script: ArabicScript,
  fontSize: number,
  screenWidth: number
): number {
  if (script !== 'indopak') return Math.round(fontSize * LINE_HEIGHT_NASKH);
  const ratio =
    screenWidth < SMALL_SCREEN_WIDTH ? LINE_HEIGHT_NASTALEEQ_SMALL : LINE_HEIGHT_NASTALEEQ;
  return Math.round(fontSize * ratio);
}

/**
 * Props to spread onto any `<Text>` rendering Quran text.
 *
 * `allowFontScaling` is off deliberately, and it is not an accessibility
 * oversight: the Arabic size slider (§5.2) is this text's size control, and
 * every line height here is computed from the chosen size. Letting the OS scale
 * the glyphs without scaling the computed `lineHeight` would overlap
 * Nastaleeq's descenders into the line below. Latin UI text scales normally.
 *
 * Ligature and contextual features are left alone rather than configured: they
 * must stay on for Arabic — turning them off breaks joined forms — and on is
 * the default on both platforms, with Android shaping from the font itself.
 */
export const arabicTextFeatures = { allowFontScaling: false } as const;
