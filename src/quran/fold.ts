/**
 * Search normalisation — shared by the build-time indexer and the runtime query.
 *
 * These two MUST stay identical: the FTS index stores folded text, so a query
 * that is not folded the same way will silently miss. That is why this lives in
 * src/ and the pipeline imports it, rather than each keeping a copy.
 *
 * Spec §6.4 wants local FTS5 search over Arabic that is diacritic-insensitive.
 * SQLite's `unicode61 remove_diacritics` does not fold Arabic harakat, so the
 * folding is done here at build time and the folded form is what gets indexed.
 * The displayed text is never touched — spec §1 rule 5: never transform ayah
 * text in code.
 */

/** Marks and signs that carry no letter identity, stripped before indexing. */
const ARABIC_MARKS = new RegExp(
  [
    '[\\u0610-\\u061A]', // Arabic signs (sallallahu alayhi wa sallam, etc.)
    '[\\u064B-\\u065F]', // harakat, shadda, sukun, superscript marks
    '\\u0670', // superscript alef
    '[\\u06D6-\\u06ED]', // Quranic annotation signs, small waqf marks, sajdah sign
    '[\\u08D3-\\u08FF]', // Arabic Extended-A combining marks
    '\\u0640', // tatweel
    '\\u061C', // Arabic letter mark
    '[\\u200B-\\u200F]', // zero-width and directional marks
    '[\\uE000-\\uF8FF]', // Private Use Area — IndoPak waqf signs and ayah ornaments
  ].join('|'),
  'gu'
);

/** Letter forms folded together so a search matches across scripts. */
const ARABIC_LETTER_FOLDS: [RegExp, string][] = [
  [/[آأإٱٲٳٵ]/gu, 'ا'], // alef variants -> alef
  [/ى/gu, 'ي'], // alef maqsura -> ya
  [/ة/gu, 'ه'], // ta marbuta -> ha
  [/ؤ/gu, 'و'], // waw with hamza -> waw
  [/ئ/gu, 'ي'], // ya with hamza -> ya
  [/ء/gu, ''], // bare hamza
];

/**
 * Fold Arabic text to its searchable form: no diacritics, no PUA ornaments,
 * unified letter shapes, single-spaced.
 */
export function foldArabic(input: string): string {
  let out = input.normalize('NFC').replace(ARABIC_MARKS, '');
  for (const [pattern, replacement] of ARABIC_LETTER_FOLDS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/gu, ' ').trim();
}

/** Fold Latin-script text: lowercase, no combining accents, single-spaced. */
export function foldLatin(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * QUL translations may carry footnote markup (`<sup foot_note=...>`) even in
 * the "simple" exports. Strip tags for the search index; the display text keeps
 * whatever the export contains so footnote rendering stays possible later.
 */
export function stripMarkup(input: string): string {
  return input
    .replace(/<[^>]*>/gu, ' ')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/\s+/gu, ' ')
    .trim();
}
