/**
 * The dhikrs the app ships with (spec §6.3: "temp/preset dhikrs — SubhanAllah
 * 33, etc.").
 *
 * These are **seeded into the `dhikrs` table** at first launch rather than read
 * from this file at render time, which is what makes them ordinary rows: the
 * user can rename one, change its target, favourite it or delete it, and it
 * stays that way. `presetKey` records where the row came from, so Settings can
 * offer to restore the shipped set without touching anything the user wrote.
 *
 * The Arabic is written here rather than read from `quran.db` because none of
 * it is Quran — these are the transmitted formulas of dhikr, and the corpus is
 * scripture only. The rule that forbids literals (`§1` rule 5, and the reader's
 * refusal to hardcode the basmala) is about ayah text, which exists in four
 * scripts and must never be transformed. This is neither.
 *
 * Counts are the transmitted ones: 33 / 33 / 34 after each prayer, 100 for the
 * rest. The app never assigns a value to any of it (§6.7).
 */

export interface DhikrPreset {
  key: string;
  name: string;
  arabic: string;
  transliteration: string;
  translation: string;
  target: number;
}

export const DHIKR_PRESETS: readonly DhikrPreset[] = [
  {
    key: 'preset.subhanallah',
    name: 'SubhanAllah',
    arabic: 'سُبْحَانَ ٱللَّٰهِ',
    transliteration: 'Subḥān Allāh',
    translation: 'Glory be to Allah',
    target: 33,
  },
  {
    key: 'preset.alhamdulillah',
    name: 'Alhamdulillah',
    arabic: 'ٱلْحَمْدُ لِلَّٰهِ',
    transliteration: 'Al-ḥamdu lillāh',
    translation: 'All praise is for Allah',
    target: 33,
  },
  {
    key: 'preset.allahuakbar',
    name: 'Allahu Akbar',
    arabic: 'ٱللَّٰهُ أَكْبَرُ',
    transliteration: 'Allāhu akbar',
    translation: 'Allah is the greatest',
    target: 34,
  },
  {
    key: 'preset.tahlil',
    name: 'La ilaha illa Allah',
    arabic: 'لَا إِلَٰهَ إِلَّا ٱللَّٰهُ',
    transliteration: 'Lā ilāha illā Allāh',
    translation: 'There is no god but Allah',
    target: 100,
  },
  {
    key: 'preset.istighfar',
    name: 'Astaghfirullah',
    arabic: 'أَسْتَغْفِرُ ٱللَّٰهَ',
    transliteration: 'Astaghfirullāh',
    translation: 'I seek forgiveness from Allah',
    target: 100,
  },
  {
    key: 'preset.salawat',
    name: 'Salawat',
    arabic: 'ٱللَّٰهُمَّ صَلِّ عَلَىٰ مُحَمَّدٍ',
    transliteration: 'Allāhumma ṣalli ʿalā Muḥammad',
    translation: 'O Allah, send blessings upon Muhammad',
    target: 100,
  },
  {
    key: 'preset.tasbih.hamd',
    name: 'SubhanAllahi wa bihamdihi',
    arabic: 'سُبْحَانَ ٱللَّٰهِ وَبِحَمْدِهِ',
    transliteration: 'Subḥān Allāhi wa biḥamdih',
    translation: 'Glory be to Allah, and praise be to Him',
    target: 100,
  },
  {
    key: 'preset.hawqala',
    name: 'La hawla wa la quwwata illa billah',
    arabic: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِٱللَّٰهِ',
    transliteration: 'Lā ḥawla wa lā quwwata illā billāh',
    translation: 'There is no might nor power except with Allah',
    target: 100,
  },
];

/**
 * The shipped collections (spec §6.9).
 *
 * These are seeded as **ordinary rows**, exactly as the dhikr presets above
 * are, so renaming one, reordering it, or deleting it behaves like any other
 * collection. `key` is what survives that: a plan (§6.7, M6) points at
 * `collection.al-kahf` rather than at a uuid that differs per device, and a
 * merge recognises two devices' copies of the same shipped collection as one
 * row rather than two.
 *
 * **The thirty juz are deliberately absent.** §6.9 lists "Juz 1–30" alongside
 * these, but a juz is already an addressable object in the *corpus* —
 * `getDivisionIndex(db, 'juz')` — and seeding thirty copies of boundaries that
 * `quran.db` already holds would be a second copy of the same facts, which is
 * the mistake §6.11 names about pages and §4.2 names about text. Listen lists
 * juz from the corpus; this table is for the sets the corpus cannot express.
 *
 * Ranges are inclusive and written as verse *keys* — surah and ayah — never as
 * corpus verse ids. Two reasons: §6.11's rule is that a stored position is a
 * verse key, and the user database is migrated with no corpus connection open,
 * so an id-based range could not be seeded here at all.
 */
export interface CollectionPreset {
  key: string;
  name: string;
  /** §6.9's parentheticals: the occasion is the reason the set exists. */
  occasion: string | null;
  ranges: { firstSurah: number; firstAyah: number; lastSurah: number; lastAyah: number }[];
}

export const COLLECTION_PRESETS: CollectionPreset[] = [
  {
    key: 'collection.juz-amma',
    name: "Juz 'Amma",
    occasion: null,
    ranges: [{ firstSurah: 78, firstAyah: 1, lastSurah: 114, lastAyah: 6 }],
  },
  {
    key: 'collection.al-kahf',
    name: 'Al-Kahf',
    occasion: 'friday',
    ranges: [{ firstSurah: 18, firstAyah: 1, lastSurah: 18, lastAyah: 110 }],
  },
  {
    key: 'collection.night',
    name: 'Al-Mulk & As-Sajdah',
    occasion: 'night',
    ranges: [
      { firstSurah: 67, firstAyah: 1, lastSurah: 67, lastAyah: 30 },
      { firstSurah: 32, firstAyah: 1, lastSurah: 32, lastAyah: 30 },
    ],
  },
  {
    key: 'collection.protection',
    name: 'Ayatul Kursi & the last two of Al-Baqarah',
    occasion: null,
    ranges: [
      { firstSurah: 2, firstAyah: 255, lastSurah: 2, lastAyah: 255 },
      { firstSurah: 2, firstAyah: 285, lastSurah: 2, lastAyah: 286 },
    ],
  },
];
