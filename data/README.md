# QUL data pipeline

Builds `assets/db/quran.db` — the read-only database the app bundles — from
[QUL](https://qul.tarteel.ai) exports (spec §4.1–4.2).

QUL has no API: its resources are meant to be downloaded and packaged with your
project, and the download links are generated in the browser, so the files are
fetched by hand. `manifest.ts` is the record of exactly which resource each file
is, so the set stays reproducible.

## 1. Download

Open each link, choose the **SQLite** download, and drop the file into
`data/sources/`. Do not rename anything — the pipeline identifies files by their
table shape and name.

Where a page offers several variants, take the **plain / simple** one: no
footnote tags, no chunks, no inline footnotes.

### Quran text — ayah by ayah (4, all required)

| Resource                                             | Link                                       |
| ---------------------------------------------------- | ------------------------------------------ |
| Uthmani                                              | https://qul.tarteel.ai/resources/quran-script/88 |
| Uthmani simple                                       | https://qul.tarteel.ai/resources/quran-script/82 |
| Imlaei                                               | https://qul.tarteel.ai/resources/quran-script/83 |
| IndoPak                                              | https://qul.tarteel.ai/resources/quran-script/90 |

### Quran text — word by word (4; Uthmani and IndoPak required)

Powers tap-a-word and the audio word highlight (spec §6.4).

| Resource       | Link                                             |
| -------------- | ------------------------------------------------ |
| Uthmani        | https://qul.tarteel.ai/resources/quran-script/56 |
| Uthmani simple | https://qul.tarteel.ai/resources/quran-script/53 |
| Imlaei         | https://qul.tarteel.ai/resources/quran-script/54 |
| IndoPak        | https://qul.tarteel.ai/resources/quran-script/55 |

### Word-by-word gloss (2, required)

| Resource                           | Link                                              |
| ---------------------------------- | ------------------------------------------------- |
| English Word by Word Translation   | https://qul.tarteel.ai/resources/translation/92    |
| English word-by-word transliteration | https://qul.tarteel.ai/resources/transliteration/71 |

### Ayah transliteration (1, required)

| Resource                            | Link                                               |
| ----------------------------------- | -------------------------------------------------- |
| Transliteration — Ayah by Ayah (EN) | https://qul.tarteel.ai/resources/transliteration/72 |

### Translations (4; Saheeh required)

Saheeh International is the English default; the others are the most-used
translation per launch market (spec §4.2).

| Language   | Resource                              | Link                                            |
| ---------- | ------------------------------------- | ----------------------------------------------- |
| English    | Saheeh International                  | https://qul.tarteel.ai/resources/translation/193 |
| Urdu       | Maulana Muhammad Junagarhi            | https://qul.tarteel.ai/resources/translation/305 |
| Turkish    | Diyanet İşleri                        | https://qul.tarteel.ai/resources/translation/148 |
| Indonesian | Indonesian Islamic Affairs Ministry   | https://qul.tarteel.ai/resources/translation/224 |

If you would rather ship a different Urdu, Mufti Taqi Usmani is
[translation/153](https://qul.tarteel.ai/resources/translation/153) — update
`manifest.ts` and `TRANSLATION_META` together if you swap any of these.

### Mushaf page layout (1, optional but wanted — spec §6.11 stage 1)

| Resource                        | Link                                              |
| ------------------------------- | ------------------------------------------------- |
| KFGQPC V2 layout (1421H print)  | https://qul.tarteel.ai/resources/mushaf-layout/10 |

Take the **SQLite** download. This is the *line table* — 604 pages × 15 lines,
a few hundred KB — and it is the whole of stage 1: page numbers in the reader
header, page-based jump navigation, per-page bookmarks, and progress read as
"page 47 of 604" instead of an ayah count.

The **fonts** that make a page look printed are a different thing entirely:
hundreds of per-page glyph files, tens of MB per layout, and a downloadable
pack (spec §4.3), never a bundled source. That is stage 2, post-launch.

A build with no layout is a working app with the page features switched off,
not a broken one — `data:verify` reports it as a skip.

### Metadata (8, from one page)

All eight resources at https://qul.tarteel.ai/resources/quran-metadata —
**surah**, **ayah**, **juz**, **hizb**, **rub**, **manzil**, **ruku**, **sajda**.
Surah, ayah, juz, hizb and sajda are required; the rest are optional.

### Fonts (2) — these go in `assets/fonts/`, not `data/sources/`

| Font                                                  | Link                                       | Format |
| ----------------------------------------------------- | ------------------------------------------ | ------ |
| QPC Hafs (KFGQPC Uthmanic Hafs)                       | https://qul.tarteel.ai/resources/font/245  | ttf    |
| IndoPak Nastaleeq — the **"With Waqf Lazmi"** variant | https://qul.tarteel.ai/resources/font/242  | ttf    |

The waqf-lazmi variant is not optional: IndoPak encodes its waqf signs and the
end-of-ayah ornament in the Private Use Area (U+E000–U+E0FF). This is measured,
not assumed — `npm run data:verify` finds 9 PUA codepoints in our IndoPak text
that Amiri leaves unmapped, which would render as tofu.

Which face renders which script was likewise decided by measurement, not by the
font names (see `arabicFontFamily` in `src/theme/typography.ts`):

| Script                   | Font              | Why                                                        |
| ------------------------ | ----------------- | ---------------------------------------------------------- |
| uthmani, uthmani_simple  | KFGQPC Hafs       | Full coverage                                               |
| imlaei                   | Amiri             | KFGQPC Hafs does not map U+0622 (آ), used 1,511 times       |
| indopak                  | IndoPak Nastaleeq   | The only face here that maps the PUA waqf signs             |

## 2. Check what landed

```sh
npm run data:inspect            # add --verbose for table and column detail
```

It prints which manifest entry each file was bound to, what is still missing,
and any file it could not place. If two files of the same shape get confused —
most likely among the translations — write an explicit mapping:

```sh
npm run data:inspect -- --write-mapping   # scaffolds data/sources/mapping.json
```

Then fill in `{ "translation.ur.junagarhi": "<file name>.db" }` and re-run.

## 3. Build and verify

```sh
npm run data:build              # --allow-partial to build without every required source
npm run data:verify             # always run this after a build
```

`data:build` writes `assets/db/quran.db` and reports row counts per dataset.

`data:verify` is the gate. It checks structural integrity (verse and chapter
counts, division coverage, no orphan words, no ayah without a translation),
proves **every codepoint in every script is mapped by the font assigned to that
script** — tofu is not something to discover on a device — and round-trips a
sample of ayahs through search in all four script spellings. It exits non-zero
on failure.

## Trying it without the downloads

```sh
npm run data:fixtures                                          # writes .tmp/fixtures
QUL_SOURCES=.tmp/fixtures QUL_OUTPUT=.tmp/quran.db npm run data:build
```

`fixtures.ts` generates synthetic databases in exactly QUL's export shapes, so
the whole pipeline can be exercised offline. Its Arabic is deliberately dhikr
vocabulary, never Quran text, so a fixture can never be mistaken for scripture.

## What gets built

One database rather than one per dataset. The spec's "one DB per dataset" splits
bundled read-only content from the writable user DB; keeping the bundled corpus
in a single file avoids `ATTACH` on every reader query and keeps the first-launch
copy to one file. Downloadable packs (extra translations, tafsirs, audio) stay
separate files, as in spec §4.3.

| Table                    | Holds                                                        |
| ------------------------ | ------------------------------------------------------------ |
| `chapters`               | 114 surahs with Arabic and Latin names, revelation info       |
| `verses`                 | The 6,236-ayah spine, plus juz / hizb / rub / manzil / ruku / sajdah |
| `verse_texts`            | Ayah text, one row per (verse, script)                        |
| `words`, `word_texts`    | Word positions and per-script word text                       |
| `word_glosses`           | English word-by-word translation and transliteration          |
| `verse_transliterations` | Ayah-level English transliteration                            |
| `translation_sources`, `translations` | The bundled translations                         |
| `verse_search`           | FTS5 index, `rowid` = `verses.id`                             |
| `mushaf_layouts`, `mushaf_lines` | One bundled page layout, one row per line (spec §6.11 stage 1) |
| `verse_pages`            | Which page each ayah starts on, per layout — derived at build time |
| `attributions`           | Per-resource credit for the in-app credits screen (spec §4.1) |
| `build_meta`             | Schema version, build time, which scripts and sources went in |

### Searching it

`verse_search` stores **folded** text: Arabic with diacritics, tatweel, PUA
ornaments and alef/ya/ta-marbuta variants normalised away, so a query typed
without harakat still matches. SQLite's own `remove_diacritics` does not fold
Arabic, which is why this happens at build time.

**Every script's spelling is indexed, not just one.** Folding strips diacritics
but deliberately does not rewrite rasm, and the scripts genuinely disagree:
Uthmani has ٱلصِّرَٰط where Imlaei and IndoPak have ٱلصِّرَاط, and ٱلْكِتَٰب against
ٱلْكِتَاب. Indexing Uthmani alone meant a search for الصراط — the modern spelling
almost everyone types — returned nothing, while الصرط returned 6 hits. The index
now holds the distinct folded form from each script per ayah, so either spelling
hits; identical forms collapse, so the cost was about 1.3 MB.

Queries must be folded the same way or they will silently miss. Both sides
import the same functions from `src/quran/fold.ts` — build-time indexing and
runtime querying, one implementation:

```ts
import { foldArabic } from '@/quran/fold';

const rows = await db.getAllAsync(
  'SELECT rowid FROM verse_search WHERE arabic MATCH ?',
  foldArabic(userInput)
);
```

Display text always comes from `verse_texts`; the folded copy is only ever an
index. Ayah text is never edited, corrected, or reflowed (spec §1 rule 5).

## Notes

- **Two known quirks in QUL's data**, both benign, both left as-is because the
  pipeline never edits source text:
  - `uthmani_simple` has one blank word, at `2:181:15` (the ayah-number token).
    Every other script has it. Skip empty `word_texts` rows when rendering.
  - `uthmani` and `uthmani_simple` disagree on word separation in 5 ayahs
    (`بعدما` against `بعد ما`) and on a ya in `12:39` / `12:41`. Both are
    legitimate orthographic variants of the same text.
- **Page number is a property of the layout, not of the ayah**, which is why
  there is no `page` column on `verses`. QUL publishes 12 layouts and they
  disagree (15-line Madani is 604 pages; the 13- and 16-line IndoPak mushafs are
  neither 604 nor each other), so two people reading the same ayah in different
  layouts are on different pages and both are right. The layout export is a line
  table — `page_number`, `line_number`, `line_type`, `is_centered`,
  `first_word_id`, `last_word_id`, `surah_number` — whose word ids are QUL
  `word_index` values, which is exactly what `words.id` already holds, so it
  joins onto the corpus with no id mapping and onto the audio segment timestamps
  for free. The builder loads it into `mushaf_layouts` and `mushaf_lines`, and
  derives `verse_pages` once: a verse's page is the page of the line holding its
  **first** word, so an ayah spanning a page break belongs to the page it starts
  on. Spec §6.11 has the full design.
- **Font licences.** KFGQPC Hafs is free to use, copy and distribute but may not
  be modified or sold — fine for bundling, and its EULA should be reproduced on
  the credits screen. Bricolage Grotesque and Amiri are OFL, with their licences
  in `assets/fonts/`.
- **`data/sources/` is gitignored.** The inputs are large and re-downloadable;
  `manifest.ts` is what makes the set reproducible.
- **`assets/db/quran.db` is a build output that ships in the binary.** The spec
  wants it versioned, so it is committed — through **Git LFS**, since it is
  38.8 MB (see `.gitattributes`). Clone with `git lfs install` done first, or
  the file arrives as a pointer and the app fails to open it.
- Respect each resource's attribution terms; they are copied into the
  `attributions` table at build time for the credits screen.
