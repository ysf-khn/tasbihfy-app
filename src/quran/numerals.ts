/**
 * Eastern Arabic-Indic numerals, for the ayah marker and surah badges.
 *
 * This transforms a number the app generated, never text from the corpus —
 * spec §1 rule 5 forbids touching ayah text, and nothing here does. QUL's own
 * end-of-ayah token already carries the numeral in each script, but it is a
 * separate word row rather than part of `verse_texts`, so a reader that draws
 * its own marker has to produce the digits itself.
 */

const EASTERN = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicNumerals(value: number): string {
  return String(value).replace(/\d/gu, (digit) => EASTERN[Number(digit)]);
}
