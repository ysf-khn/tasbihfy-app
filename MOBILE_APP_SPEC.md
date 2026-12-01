# Tasbihfy Mobile — Product & Technical Spec

Spec for the native mobile version of Tasbihfy. It is built as a **standalone Expo project** with no code dependency on the existing web app (tasbihfy.com), which stays a separate product on the web. The mobile app is a native build carrying over the same product and the same design language, improving on it wherever native capabilities allow.

This document is self-contained. Every design token, geometry path, data source, and behavioral requirement needed to build the app is written out below — nothing here requires reading another codebase.

Goal: the best Quran / tasbih / prayer app available — fully offline, fast, beautiful, and respectful of the user (no ads, no dark patterns, no account requirement).

---

## 0. Build status

_Last updated 2026-08-31. Milestone detail lives in section 10; this is the short version._

**In the repo now — M1, M2 and M3 complete.**

- Expo SDK 57 project on the New Architecture, TypeScript strict, expo-router. Dev build only (`npm run prebuild`), never Expo Go.
- Full section-3 dependency set installed on SDK-compatible versions: Skia 2.6.2, expo-sqlite / audio / notifications / location / sensors / haptics / localization / sharing / file-system, MMKV 4 (with Nitro), `adhan`, react-native-view-shot.
- Design system in `src/theme` — both palettes from 5.1 exactly, spacing/radii/lattice/ornament/motion tokens, the typography rules from 5.2, and a theme provider (system/light/dark) persisted to MMKV. `palette.ts` is the only file in the codebase permitted to contain raw hex.
- The geometric identity from 5.3, drawn in Skia, in `src/components/geometry` — the rub el hizb tile tiled edge-to-edge into a single path, all five fade masks at their exact stop values, the star-8 badge with its inset-hairline variant, ornament divider, heading rule, and gold double-frame.
- A design-foundation reference screen at `/` rendering every token, fade variant, badge, and type step, so the design language can be checked on device before features are built on it.
- `app.json` configured: bundle IDs, evergreen brand colour, light/dark splash, audio background mode, and the location / sensors / notifications plugins with their permission copy.
- Checks green: `tsc --noEmit`, ESLint (flat config), and a full `expo export --platform android`.

**Decisions taken during the build.**

- **Web dependencies removed.** Web builds are a non-goal (section 2), so `react-native-web` and `react-dom` are not installed and there is no `web` script or config key.
- **Fonts load at runtime** via `useFonts`, not the expo-font config plugin — the plugin derives iOS family names from the font file rather than the key you pass, which is not deterministic across platforms.
- **Bricolage Grotesque and Amiri ship now**, both OFL, with their licences beside them in `assets/fonts`.

**The data pipeline is built** (4.1–4.2). `data/` turns QUL exports into the single read-only `assets/db/quran.db` the app bundles; `data/README.md` carries the download checklist and the output schema.

- QUL generates its download links in the browser, so source files are fetched by hand into `data/sources/`. `data/manifest.ts` records exactly which QUL resource each file is, which is what keeps the set reproducible. Files are identified by their table shape and name, with `mapping.json` as an explicit override.
- Input schemas are taken from QUL's own exporters (`TarteelAI/quranic-universal-library`, `lib/exporter/*.rb`), not inferred.
- Output tables: `chapters`, `verses` (the 6,236-ayah spine with juz/hizb/rub/manzil/ruku/sajdah), `verse_texts` per script, `words` / `word_texts` / `word_glosses`, `verse_transliterations`, `translation_sources` / `translations`, an FTS5 `verse_search`, plus `attributions` for the credits screen this section requires.
- **Search folding lives in `src/quran/fold.ts` and is shared** by the build-time indexer and the runtime query. SQLite's own `remove_diacritics` does not fold Arabic, so harakat, tatweel, PUA ornaments, and alef/ya/ta-marbuta variants are normalised at build time; a query folded any differently silently misses.
- Ayah text is copied verbatim — only the index stores a folded copy (rule 5 above).
- `npm run data:fixtures` generates synthetic sources in QUL's exact export shapes so the pipeline can be exercised end-to-end without the downloads. Their Arabic is dhikr vocabulary, never Quran text.

One deviation from 4.2, deliberate: the bundled corpus is **one** database rather than one per dataset. The split that matters is bundled-read-only versus the writable user DB; a single file avoids `ATTACH` on every reader query and keeps first-launch copying to one file. Downloadable packs stay separate, as in 4.3.

**The database is built.** All 23 QUL resources are downloaded and `assets/db/quran.db` exists — **38.8 MB**, comfortably inside the ≤120 MB base-install target in 4.2.

- 6,236 ayahs across all four scripts, 83,668 words per script, English word-by-word translation and transliteration, ayah transliteration, four translations (Saheeh International, Junagarhi, Diyanet, Kemenag), and complete juz / hizb / rub / manzil / ruku / sajdah coverage.
- `npm run data:verify` gates every build: structural integrity, **font glyph coverage against the actual text**, and a search round-trip in all four script spellings. It passes.
- Sample ayahs were cross-checked against canonical quran.com text (via the quran.ai MCP server) rather than from memory. All four scripts fold to the canonical wording.

**Two defects were found and fixed during verification**, both worth recording because they would have been invisible until users complained:

1. **Search missed the spelling people actually type.** The index was built from the Uthmani script alone, but folding deliberately does not rewrite rasm — Uthmani has ٱلصِّرَٰط where Imlaei and IndoPak have ٱلصِّرَاط. A search for الصراط returned **0 hits**; الصرط returned 6. The index now carries the distinct folded form from every script per ayah, so either spelling hits. Cost: 1.3 MB.
2. **The Uthmani font cannot render the Imlaei script.** KFGQPC Hafs does not map U+0622 (آ), which the imlaei text uses 1,511 times across 1,286 ayahs — about a fifth of the Quran would have shown tofu. Imlaei now renders in Amiri, which was measured to cover it completely.

**Fonts (5.2) now ship**: KFGQPC Hafs for uthmani and uthmani_simple, Amiri for imlaei and display Arabic, and the **IndoPak Nastaleeq** (QUL font/242, Hanafi waqf-lazmi variant) for indopak — the only face here that maps the PUA waqf signs, confirmed by measuring 9 unmapped PUA codepoints under Amiri. `hasIndopakFont` is `true`.

The IndoPak face is genuinely Nastaleeq, as this section requires: 2.11 em natural line height against 1.76 em for both naskh faces, and a GPOS table four times the size of its GSUB — cursive positioning rather than ligature stacking. That is what `LINE_HEIGHT_NASTALEEQ` at 2.6 exists for. Its internal family name is "AlQuran IndoPak by QuranWBW", which is misleading, so the bundled file is named for what it is.

**The runtime layer over `quran.db` is built** — `src/quran/` now opens, reads and searches the corpus.

- `db.tsx` copies the database out of the bundle on first launch and opens it. The copy is repeated only when the bundled file actually changes: Metro's asset MD5 is the version stamp, compared against the one MMKV recorded at the last successful open, so an app update that ships a new corpus re-copies once and every other launch does not. The connection is opened `PRAGMA query_only` — this file is read-only by contract, and the writable user DB of 4.4 is a different file.
- The corpus is published through its **own** context, `useQuranDb()`, not expo-sqlite's global one, so the user DB can mount its own provider later without the two being confusable.
- `queries.ts` is **synchronous**, which is what lets a screen mount with its ayahs already in hand as 9 asks. Sync and async here are a thread choice, not a locality one — expo-sqlite runs `*Sync` on the JS thread and `*Async` on a native background queue; the data is on device either way. Against the real 38.8 MB build: 114 chapters 0.15 ms, all 286 ayahs of Al-Baqarah with text and transliteration 1.3 ms, two translations for the same 1.3 ms, every word of Al-Baqarah 8.6 ms. **These are desktop numbers** (`node:sqlite`, same file) and want 2–4x for a phone; nothing has been profiled on real hardware yet. The budget in question is the 16.7 ms frame, not human perception — a one-off cost at mount is invisible, the same cost mid-scroll is a dropped frame, which is why `getWords` takes verse ids and callers pass the visible window.
- `search.ts` is asynchronous, so the scan happens off the JS thread while typing continues, and debounced, so ten keystrokes do not issue ten queries. It is the one read whose cost the user controls rather than the schema: a one-letter prefix matches most of the corpus and `ORDER BY bm25` ranks every match before `LIMIT` applies. Queries fold through the same `fold.ts` the indexer used, so a fully vocalised `ٱلصِّرَٰطَ`, a bare `الصرط` and the modern `الصراط` all reach the same six ayahs.
- Reading preferences (`preferences.ts`) implement 4.2's defaults — IndoPak for PK/IN/BD/LK/NP/AF, Uthmani elsewhere; the bundled translation for the device language. Translations are persisted by manifest **key**, never by `translation_sources.id`, which is assigned at build time and would silently point at a different translation after a rebuild.
- `/quran-check` is the corpus counterpart to the design-foundation screen at `/`: script picker, stacked translations, word-by-word, and live search, so the data can be checked on a device before the reader in 6.4 is built on it.

Every statement in the layer was run against the real database before the app was wired up, and `expo export --platform android` bundles the 38.8 MB asset and completes.

**The tab shell is built** (6.1). `src/app/(tabs)/` is the five-tab native bar, with one stack per tab and a placeholder inside each naming the milestone that fills it.

- Home is the group `(home)`, so its index answers `/`. Each tab owns a stack, because a screen pushed from a tab has to stay inside that tab — pushing onto the root stack slides it over the tab bar instead, which is what the two reference screens (`/design-check`, `/quran-check`) deliberately do.
- Tab icons are system glyphs wherever a system glyph exists. Only two rasters ship — a mosque for iOS, which has no mosque symbol, and the rub el hizb for Dhikr on both platforms, since neither symbol set has a tasbih. Both are generated by `scripts/generate-tab-icons.mjs` from the same numbers the Skia badge draws from, which is the 5.3 exception for OS-owned chrome working as intended.
- Three constraints of the native tab bar were confirmed while building and are now recorded in `NAVIGATION.md` because they shape features rather than the shell: **five tabs is Android's ceiling**, so no sixth destination can ever be a tab; **every tab mounts at launch** and lazy loading cannot be turned off, so expensive mount work is paid five times on a cold start; and **the tab bar's height cannot be measured**, which removes the simplest mini-player fallback for Android and iOS < 26.
- `src/components/ui/screen.tsx` is where a screen's safe-area and scroll wiring lives, once. The native bar only grants automatic content insets and scroll-to-top if it can find the screen's `ScrollView` as its first scrollable, so that contract is held in one component rather than re-derived per screen.

**The reader is built** (6.4, translation view). The Quran tab now renders the corpus: a surah index, the reader itself, and the display sheet that switches between the four scripts. This closes M1 — every script the database carries can be read on screen.

- **The surah index** is a `FlatList` of 114 rows with folded search over both the Latin and Arabic names, a continue-reading card, and the resume ayah shown on the surah it belongs to.
- **The reader** renders ayah cards: the chosen script, stacked translations, the ayah-level transliteration, word-by-word, and the star-8 verse marker, all toggleable. Long-press actions, tafsir, bookmarks and audio are M3.
- **The ayah number is drawn by the app, not read from the corpus.** `verse_texts` ends at the last word of the ayah — QUL keeps the trailing numeral as a separate word row — which is exactly why the marker can be switched off at all. It is set in naskh even under IndoPak, as 5.2 requires.
- **Scripture is never a literal in source.** The basmala printed above a surah is read back as verse 1:1 in whichever script is active, rather than pasted into a component where it would exist in only one script and be one more copy to keep correct.
- **Word-by-word queries only the ayahs on screen**, fed by the list's own viewability callback — `getWords` is the one read whose cost scales with what is asked of it, so honouring its "pass the visible window" contract is the difference between a screenful and all 83,668 words.
- **Reading position is stored per surah**, in `src/quran/position.ts`, and written from the same callback. It is in MMKV because the writable user DB of 4.4 does not exist yet; when it does, that module is the only thing that changes. This is a requirement rather than a nicety because the tab bar pops a tab's stack when its tab is re-tapped — see `NAVIGATION.md`.
- One correction fell out of building it: `arabicTextFeatures` was shaped as a mix of style and component props and had never been used. It is now props-only, and its `allowFontScaling: false` is documented for what it is — the Arabic size slider is this text's size control, and every line height is computed from the chosen size, so OS scaling without it would overlap Nastaleeq's descenders.

**Motivation and onboarding were decided before M2 was built** (6.7, 6.12), taking what is worth taking from Quranly and drawing a line under the rest, so that the counter and Home did not have to invent it.

- The rule is **count what the user did, never score what it was worth.** Days, pages, juz and prayers are facts and can be shown back honestly. Points, tiers and **accumulated hasanat** are the app assigning spiritual value, which it has no standing to do — and a hasanat total specifically makes letters-per-minute the optimisation target, which is the opposite of what a word-by-word reader with four translations is for.
- Three things fall out of architecture that already exists and that a generic habit app cannot copy: the habit day runs **Fajr to Fajr** because prayer times are computed on device, so all five prayers share a bucket and Isha at 1 a.m. counts for the night it belonged to; habit **reminders anchor to a prayer** rather than a clock time, so they track the seasons and survive travel for free; and the progress heat view is the **rub el hizb lattice**, one star per day, drawn from the geometry already in `lattice.tsx`.
- The app is five practices, so goals and streaks are **per practice** against the user's own minimum — a global streak would be either trivial or punishing. Targets adapt to pace, but asymmetrically: down quickly, up slowly.
- **The one architectural consequence is the activity ledger** in 4.4. Streaks need history, not state, and a last-read pointer cannot say whether someone read yesterday. It costs no milestone — M2 already needs the writable DB for 6.3's per-tap autosave, so this is a schema decided once instead of twice.
- Onboarding is five screens, never blocks, needs no account, and asks only what a wrong guess makes expensive. It sets which cards Home leads with; **it never changes the tab bar** (6.1).

**The writable user DB and the activity ledger are built** (4.4). `src/user/` is the app's second database — created empty on first launch, the only thing the app writes to, and what a backup or a sync would carry.

- The whole of 4.4 is created in one migration, including the tables no code writes to yet (bookmarks in M3, the prayer log in M5, dua favourites in M6). That is the point of landing it in M2: the schema is decided once, at the milestone that needs the database anyway, rather than three times after the counter, the reader and the prayer log have each invented their own state.
- **Text primary keys, `updated_at` on every row, and tombstones for deletes.** All three exist for section 7: a union merge for the ledger and last-write-wins for everything else only work if a row means the same thing on every device, and a merge that only unions rows would resurrect every delete.
- **The rollup is written in the same transaction as the row that changed it**, and a day is recomputed whole rather than adjusted by a delta — bounded by one day, self-healing, and it keeps the ledger the only source of truth. Home reads one row.
- **`day_key` is the Fajr-to-Fajr day, denormalised at write time.** Until M5 it falls back to 05:00 local; `setDayBoundary` is the single call that makes it exact, and days already written keep the key they were written with, so a timezone change never rewrites a streak.
- Neither database uses `useSQLiteContext()`, since expo-sqlite's context is global: the corpus is `useQuranDb()` and this is `useUserDb()`. Reactivity comes from SQLite's own change events, so no write has to remember to notify.

**The counter is built** (6.3). The Dhikr tab counts, over the ledger.

- **Tap anywhere, on `onPressIn`.** A counter that waits to see whether a touch becomes a drag feels broken at speed. Every tap writes the session row and its ledger row in one transaction, so a killed app never loses a count and Home is never behind the counter — no debounce and no flush queue, because SQLite is fast enough that either would be inventing a problem.
- **A sitting is one ledger row whose count grows**, not one row per tap, and **reset closes the sitting rather than zeroing it**, so a completed 33 stays in the day. Deleting a dhikr is a tombstone; the ledger keeps every sitting counted with it.
- The ring and the completion confetti are drawn in Skia from the app's own geometry (5.3), animated on the UI thread, and both honour reduce-motion. Milestones mark a position in the count and nothing else — see 6.7.
- **Volume-button counting and count-with-screen-off were cut** rather than deferred — see the note at the end of 6.3. `expo-keep-awake` came out of the dependency set with them, since the wake lock existed only for that feature. The optional tap sound is still wanted and still unbuilt; it needs an audio asset that has not been made.

**Home and Progress are built** (6.2, 6.7). Home reads today from the one rolled-up row and renders synchronously, with no skeleton and no effect, which is what the rollup exists for given every tab mounts on a cold start.

- The day is one ring — the share of chosen practices met — over a row per practice showing progress and "best 40 · now 2". Both streak numbers, always. Resume is a first-class slot: the sitting still open and the surah last read.
- **The lattice year** is one rub el hizb star per day, filled to that day's completion — a fortnight strip on Home, the full year on Progress. Fill is opacity rather than colour, because a ramp through hues would rank days against each other; and the year scrolls rather than shrinks, because 52 columns across a phone gives a 3 dp cell at which the stars stop reading as stars. Both views draw one Skia canvas, not one per day.
- Progress carries the per-practice streaks, the year, and a stepper for each daily intention. What is absent is the point of the screen: no points, levels, tiers, leaderboard, or hasanat total.

**Onboarding is built, minus its prayer screens** (6.12). Three of the five: the promise, the practice picker, and the daily intention. Location and reminders wait for M5, because both configure a prayer engine that does not exist yet — and asking for notification permission for a reminder the app cannot schedule would spend the one honest moment there is to ask.

- It never blocks: every screen is skippable, the skip is always on screen rather than hidden in a corner, and skipping leaves the defaults the first migration already seeded. Skipping and finishing set the same flag.
- The picker offers only the practices the app can currently record. Offering one it cannot would put a goal on Home that can never be met, which is the manufactured failure 6.7 refuses; showing it greyed out would be an advertisement in the middle of a first run. Each later milestone adds its own.

**M3 is built** — the Quran tab is now everything 6.4 asks of it, plus stage 1 of page mode.

- **Reading writes to the activity ledger**, which is the one architectural change of the milestone and what makes a reading streak, a page count and a khatma possible at all. An ayah counts when it has been on screen for two seconds: flicking past forty ayahs records nothing, which is 6.7's *count what the user did, never score what it was worth* applied to a scroll view.
- **Volume and coverage went into different tables**, and that is the schema decision worth recording. "How many ayahs today" is a sum and stays in `activity`; "which pages" and "how far through the mushaf" are *sets*, because summing a set counts a page twice the second time it is opened. So `reading_pages` holds one row per page touched, and `khatma` holds a 780-byte bitmap over the 6,236 ayahs — exact, cheaper than a list of what has been read would be, and only ever gaining bits.
- **The player claims what it recites.** 4.4 keeps `source` on the ledger so the same ayah is not counted twice when the reader and the player are both open; the reader's recorder stands down while audio plays and playback records `listen`. That is one milestone early against section 10, and it is not optional: in-reader audio exists now, so the deduplication rule has to exist now.
- **One playback engine, mounted above the tabs** (6.9), with ayah-level audio rather than surah files — the reader plays *from* an ayah, repeats one, autoplays to the next and highlights words inside one, all of which a surah-length file would have to seek into. The playhead is deliberately not React state: word highlight needs it ten times a second, and state would re-render every ayah card at that rate.
- **One manifest per surah carries both the audio URLs and the word timestamps**, fetched once and cached, which is what 4.3 means by fetching timing data with the reciter's metadata rather than per download: word highlight then works streamed as well as downloaded. It also means no reciter's CDN path is hard-coded, which matters because the three are not all on the same host.
- **Tafsirs are packs the app builds on the device**, 114 responses folded into one SQLite file. There is no single archive to fetch, and building it is what makes the download resumable at a surah boundary and a half-finished pack a usable one. Every pack in 4.3 is many small units, which is why pause and retry are the same button and why a pack is never corrupt.
- **Mushaf page mode, stage 1** (6.11). The pipeline loads a QUL layout's line table into `mushaf_layouts` / `mushaf_lines` and derives `verse_pages` once at build time. Page mode is the reader's second *view* — same route, same last-read pointer, same bookmarks, same engine, and switching lands on the same ayah — and it draws the printed page's real line breaks from the corpus's own Unicode words. Stage 2's glyph fonts stay post-launch.
- **Nothing stores a page.** A page is a property of the layout, so bookmarks, last-read and the ledger all store the verse and a page is derived for display, exactly as 6.11 requires.
- Also built: verse actions on long-press (play from here, bookmark, tafsir, share, copy), bookmarks with tombstones, the jump drawer with its page tab, the search screen over the FTS layer that has existed since M1, ayah share cards in the design language, the reading settings drawer with its three tabs, the downloads and storage screen, and khatma on Progress.

**Known gaps, ordered by what blocks the most.**

1. **Nothing has run on a device.** Every check so far is static — typecheck, lint, an Android bundle, and the SQL run against the real database on a desktop. The shell's safe-area assumptions, whether Android tints the two raster tab icons, how the audio engine behaves across an interruption, and every timing number in this section are unverified on hardware. `NAVIGATION.md` lists what to look at first.
2. **The IndoPak mushaf layout and most reciters have not been downloaded.** The Madani layout ([mushaf-layout/10](https://qul.tarteel.ai/resources/mushaf-layout/10)) is now in — 9,046 lines, 604 pages, every ayah with a page — so page mode, page numbers, the jump drawer's page tab and khatma-measured-in-pages are live. Still to fetch, both blocked only on QUL generating its links in a signed-in browser: the **IndoPak 16-line Taj layout** ([mushaf-layout/11](https://qul.tarteel.ai/resources/mushaf-layout/11)), which is the mushaf the readership §4.2's IndoPak script default already targets actually reads; and the **remaining twelve reciters** — only Sudais is bundled, so he is currently the whole reciter picker. `data/README.md` has every row.
3. ~~**The mini-player has no implementation for Android or iOS < 26.**~~ **Settled 2026-12-01**, opening M4. `NativeTabs.BottomAccessory` is the iOS 26 tab-bar accessory and there is no equivalent elsewhere, and the tab bar’s height cannot be measured — so the mini-player stopped being a thing that floats above the tab bar and became **the last row of a tab screen’s own content box**, which already ends where the bar begins. One stateless component, two mounts, no measurement: `NAVIGATION.md` consequence 2 has the three geometries. Not yet run on hardware.
4. Splash and notification icon are still Expo template artwork and need the star-8 mark on evergreen (5.3). The **app icon** is now generated from the Tasbihfy logo by `npm run icons` — note its teal is not the emerald of 5.1, so the icon reads cooler than the app interior.
5. **The counter's optional tap sound is unbuilt** (6.3) — it needs an audio asset that has not been made. It is the only thing 6.3 still asks for; volume-button counting and screen-off counting were cut from the spec rather than deferred.
6. **Downloaded audio is not excluded from OS device backups**, which section 7 asks for. `expo-file-system` exposes no way to set iOS's exclusion attribute, so the files sit in Documents and a device backup carries them. It costs a backup its size rather than costing the user anything, and it is recorded in `src/audio/files.ts` rather than papered over.
7. **`UIBackgroundModes: ["audio"]` is now honest but unexercised.** In-reader audio genuinely plays in the background and claims the lock-screen controls, so 11.1's automatic 2.5.4 rejection no longer applies on its face — but nobody has backgrounded the app on a device and confirmed it. It stays on the release gate (11.5, item 3) until someone has.

---

## 1. Core principles

1. **Offline is the default, not a fallback.** The entire Quran (all scripts), word-by-word data, core translations, all duas, adhkar, and 99 names ship inside the app. Prayer times are computed on-device. A user who installs the app and never goes online again loses nothing except audio downloads, extra translation packs, and account sync.
2. **No network calls on the critical path.** Opening a surah, counting dhikr, or checking prayer times must never show a spinner that depends on a server.
3. **Guest-first.** Everything works without an account — no sign-in wall anywhere. An account only adds cross-device sync.
4. **Keep the Tasbihfy design language** (section 5). Emerald + gold on warm ivory, rub el hizb geometry, no gradients.
5. **Data integrity.** Quran text comes only from verified sources (QUL / Quran Foundation datasets). Never generate, "fix," or transform ayah text in code.

## 2. Non-goals (v1)

- Tablet-optimized layouts (design mobile-first; don't break on tablets, don't optimize).
- Watch apps.
- Social features, comments, communities.
- In-app tafsir _authoring_ or notes sync beyond bookmarks.
- Web or desktop builds from this codebase — the existing web app continues to serve those users independently.

---

## 3. Tech stack

| Concern                              | Choice                                                                        | Notes                                                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Framework                            | Expo (latest SDK, New Architecture), TypeScript strict                        | Prebuild/CNG, not Expo Go — config plugins are needed for widgets, notification sounds, audio                               |
| Navigation                           | expo-router                                                                   | Tab bar + stacks; deep links mirror web URLs (`tasbihfy.com/quran/al-fatihah` opens in app via Universal Links / App Links) |
| Quran & content DB                   | expo-sqlite (bundled read-only DBs shipped as assets, copied on first launch) | One DB per dataset; see section 4                                                                                           |
| User data DB                         | expo-sqlite (separate writable DB)                                            | Sessions, progress, bookmarks, prayer log — this is the file that gets backed up                                            |
| Fast prefs                           | react-native-mmkv                                                             | Settings, last-read pointer, feature flags                                                                                  |
| Animations                           | react-native-reanimated                                                       |                                                                                                                             |
| Patterns, progress ring, star shapes | @shopify/react-native-skia                                                    | The geometric identity is drawn, not shipped as images (section 5.3)                                                        |
| Audio                                | expo-audio                                                                    | Background playback, lock-screen controls, per-word highlight from timestamp data                                           |
| Haptics                              | expo-haptics                                                                  |                                                                                                                             |
| Notifications                        | expo-notifications (local, scheduled)                                         | Prayer times + daily reminder computed and scheduled on-device; push only as an optional extra later                        |
| Location                             | expo-location                                                                 | One-shot fix for prayer times; no background tracking                                                                       |
| Qibla compass                        | expo-sensors (magnetometer) + Location heading                                |                                                                                                                             |
| Prayer calculation                   | `adhan` (npm, batoulapps)                                                     | Replaces the Aladhan API entirely — fully offline                                                                           |
| Share cards                          | react-native-view-shot + expo-sharing                                         | Replaces html-to-image                                                                                                      |
| Auth (optional sync)                 | Better Auth with `@better-auth/expo` client                                   | Points at the same backend that serves tasbihfy.com, so accounts are shared                                                 |
| Builds & OTA                         | EAS Build + EAS Update                                                        |                                                                                                                             |
| Widgets                              | react-native-android-widget (Android), expo-apple-targets + WidgetKit (iOS)   | Section 8                                                                                                                   |

---

## 4. Offline data architecture

### 4.1 Source: QUL, not the API

Rather than calling a content API at runtime, the app **bundles datasets from QUL** (Quranic Universal Library, qul.tarteel.ai) — the same organization's downloadable-data arm. QUL states its resources "are intended for you to download and package with your own project; no API is available," and offers SQLite/JSON downloads of scripts, translations, tafsirs, word-by-word data, segmented audio timestamps, mushaf page layouts, fonts, and metadata. Respect each resource's attribution/license terms and show them on an in-app credits screen.

A repeatable **data pipeline script** (in the new repo, run at build time, checked-in outputs versioned) downloads QUL datasets and produces the bundled SQLite files. Never hand-edit these.

### 4.2 Ships in the app binary

| Dataset                                                                                                                                               | Approx. size    | Notes                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quran text: `uthmani`, `uthmani_simple`, `imlaei`, `indopak`                                                                                          | ~3–4 MB each    | All four scripts ship. The default is picked from device region on first launch — IndoPak for the subcontinent (PK, IN, BD, LK, NP, AF), Uthmani everywhere else — and is changeable at any time                  |
| Word-by-word translation + transliteration (English)                                                                                                  | ~10–15 MB       | Powers tap-a-word and audio word highlight                                                                                                                                                                        |
| 3–5 bundled translations                                                                                                                              | ~2 MB each      | Saheeh International as the English default, plus the most-used translation per launch market (e.g. one Urdu, one Turkish, one Indonesian)                                                                        |
| Metadata (surahs, juz, hizb, pages, sajdah), ayah transliteration                                                                                     | small           |                                                                                                                                                                                                                   |
| Hisnul Muslim (~128 chapters / ~259 duas), 99 Names, adhkar sets, hadith-of-the-day pool                                                              | small           | Every dua carries Arabic, translation, and transliteration; chapters carry Arabic and English titles. Source from a public Hisnul Muslim dataset (e.g. sunnah.com/hisn) and normalize into SQLite in the pipeline |
| Fonts: Uthmanic Hafs (KFGQPC), IndoPak Nastaleeq (waqf-lazim variant — see 5.2 for why this one is mandatory), Amiri or equivalent for display Arabic | ~5–15 MB        | From QUL's fonts section                                                                                                                                                                                          |
| One reciter's audio                                                                                                                                   | **not bundled** | Even one full mushaf is 300 MB+; see 4.3                                                                                                                                                                          |
| Per reciter: every ayah's audio URL + word timings                                                                                                    | ~1.4 MB each    | The recitation *metadata*, not the audio. This is what lets playback and word highlight work with no runtime API — see 4.3. Bundle as many reciters as the picker should offer                                    |

Target: base install ≤ 120 MB. All-text-no-audio is what makes "the whole Quran in the app" viable.

### 4.3 Downloadable packs (in-app download manager)

- **Audio, per reciter**: chapter audio files, downloadable per surah or "download all" per reciter, stored in app documents (excluded from cloud device backups — re-downloadable). Mishary Alafasy is the default reciter, with Husary and Abdul Basit as the other two first-class options. When online, audio also **streams with cache-as-you-play** (music-app behavior): playback starts immediately from the CDN, played files land in the cache, and explicit downloads are only needed for guaranteed offline listening. **QUL's segmented timestamps are bundled, not downloaded** — this section originally said "bundle or fetch"; M3 built the fetch and then replaced it, because QUL's ayah-by-ayah recitation export carries the audio URL *and* the word timings for all 6,236 ayahs in ~1.4 MB of database per reciter. Bundling them costs a little binary and removes the last third-party runtime dependency from playback: text sync works streamed, downloaded, and on a first play with no signal, and no reciter's CDN path is hard-coded anywhere. The reciter list is then whatever was built in, which is what makes offering a dozen of them cheap.
- **Additional translations**: the full 200+ catalog as small per-translation downloads, grouped by language with a search field. Multi-select — several translations can be shown stacked under each ayah.
- **Tafsirs**: Ibn Kathir English as the default first pack; others downloadable. Tafsirs are big — never bundle.
- **Mushaf page rendering**: the per-page glyph fonts that make a page look like the printed mushaf — hundreds of font files per layout, tens of MB, so a pack per layout and never bundled. The **layout data itself is small and ships in the binary**; only the fonts are a download. See 6.11, which specifies the split.

Download manager requirements: per-item progress, pause/resume, retry, "Wi-Fi only" toggle, storage usage screen with per-pack delete.

### 4.4 User data (writable DB)

Local-first tables — the app writes here first and always, and sync is layered on top:

- `dhikrs` (name, arabic, transliteration, target, favorite)
- `dhikr_sessions` (dhikr id, count, started/completed timestamps)
- `prayer_log` (5 prayers/day, tap-to-mark, streak)
- `quran_bookmarks`, `last_read` (surah + ayah)
- `dua_favorites`
- `settings_snapshot` (mirror of MMKV prefs, so a backup restores settings too)
- `profile` (the practices chosen at onboarding, and their order on Home — 6.12)
- `goals` (per-practice daily target, its unit, and when it was set)

Every row carries `updated_at`. Merges are last-write-wins per row by timestamp comparison, never whole-table overwrites — this is what makes both restore-from-backup and optional account sync safe.

#### The activity ledger

Progress, streaks and khatma tracking (6.7) all need history, not state. A last-read pointer cannot tell you whether someone read yesterday. So the writable DB is built around an append-only ledger, and the aggregates are rolled up rather than recomputed:

```sql
activity(id, kind, at, day_key, surah, ayah, count, seconds, source, updated_at)
daily_summary(day_key, ayahs, pages, seconds, dhikr_count, prayers, practices_met, updated_at)
```

`kind` is the practice — read, listen, dhikr, adhkar, prayer. `source` is the surface it came from, so the same read is not counted twice when the reader and the player are both open.

Four things about this are decisions, not schema noise:

- **`day_key` is denormalised at write time**, from that day's Fajr (see 6.7 on why the boundary is Fajr rather than midnight). Deriving it at read time would silently re-bucket history the first time a user crosses a timezone, quietly rewriting a streak they earned.
- **`daily_summary` is a rollup, not a cache to be rebuilt.** Home must render synchronously with no skeleton (section 9), and every tab mounts at launch (6.1) — so Home's stats have to be one row read, never an aggregate over a log that grows for years. It is written in the same transaction as the activity row.
- **This does not cost a milestone.** M2 already needs the writable DB, because 6.3 has dhikr sessions autosaving on every tap. The ledger is a schema decision made once at that point rather than twice — retrofitting an event log after the counter, the reader and the prayer log have each invented their own state is the expensive version.
- **Append-only is the easiest thing there is to sync** (section 7): rows are never edited, so the merge is a union rather than a conflict.

The web app's `daily_progress` table is deliberately absent. It is `daily_summary` here, covering every practice rather than dhikr alone.

---

## 5. Design language

This is the part of Tasbihfy to carry over exactly. The identity is: **emerald + gold on warm ivory, classical manuscript palette, rub el hizb (8-pointed star) geometry, flat colors, no gradients ever.**

### 5.1 Palette

These are the canonical values, given as sRGB hex (converted from the original OKLCH definitions). Keep the semantic _names_ below as the app's token vocabulary; components reference tokens, never raw hex.

**Light ("warm ivory day")**

| Token                            | Hex                                           | Use                                     |
| -------------------------------- | --------------------------------------------- | --------------------------------------- |
| base-100                         | `#f9f5ec`                                     | App background (warm ivory)             |
| base-200                         | `#f3ecdf`                                     | Cards, raised surfaces                  |
| base-300                         | `#e4dac5`                                     | Borders, skeletons                      |
| base-content                     | `#142920`                                     | Body text (near-black evergreen)        |
| primary                          | `#095b41`                                     | Emerald — buttons, active states, brand |
| primary-content                  | `#f9f5ec`                                     | Text on primary                         |
| secondary                        | `#bc913a`                                     | Gold — ornaments, dividers, accents     |
| secondary-content                | `#2b1c00`                                     | Text on gold                            |
| accent                           | `#285581`                                     | Deep blue — links, tertiary actions     |
| neutral                          | `#193429`                                     | Dark panels (hero bands)                |
| info / success / warning / error | `#386e99` / `#2a7449` / `#dca744` / `#a83630` | Status                                  |

**Dark ("evergreen night")**

| Token                                | Hex                                           |
| ------------------------------------ | --------------------------------------------- |
| base-100 / 200 / 300                 | `#12201b` / `#0d1915` / `#1c2d27`             |
| base-content                         | `#e9e4d9`                                     |
| primary / primary-content            | `#62b995` / `#071a13`                         |
| secondary (gold) / secondary-content | `#d9b15b` / `#2a1d00`                         |
| accent / accent-content              | `#84afdc` / `#0b1723`                         |
| neutral                              | `#1e332b`                                     |
| info / success / warning / error     | `#73abda` / `#6fb789` / `#e9b452` / `#e27368` |

Light and dark themes, following system by default with a manual override. Android theme color / iOS accent: `#0d5c47`.

### 5.2 Typography

- **Latin**: Bricolage Grotesque for all UI text.
- **Arabic (Quran)**: Uthmanic Hafs / Amiri-class naskh, line-height ~2.2, ligature features on.
- **Arabic (IndoPak script)**: an IndoPak Nastaleeq font that includes the waqf-lazim marks. This is not interchangeable with a generic Arabic font: IndoPak text encodes its waqf signs and the end-of-ayah ornament in the Unicode Private Use Area (U+E000–U+E0FF), which Amiri, Noto Naskh, and Scheherazade all render as tofu boxes — only a real IndoPak font maps those glyphs. Nastaleeq slopes downward and needs extra leading (~2.6 line-height, ~2.4 on small screens). Verse-number badges sitting inside IndoPak text should stay in naskh; Nastaleeq numerals are too thin and too tall-lined to read at badge size.
- User controls: Arabic size slider (5 steps, default large), translation size slider, naskh ↔ nastaliq preference for dua/adhkar text.

**Built.** The scale, size steps, and line-height rules are in `src/theme/typography.ts`, and fonts register at runtime through `useFonts` rather than the expo-font config plugin (the plugin takes iOS family names from the font file, not from the key you pass, so it is not deterministic across platforms). Bricolage Grotesque ships in four weights. **Still to source from QUL, with licence review:** KFGQPC Uthmanic Hafs and the waqf-lazim IndoPak Nastaleeq. Until they land, Amiri is the Amiri-class naskh stand-in this section allows, `nastaleeq` aliases it, and the `hasIndopakFont` flag stays `false` so the IndoPak script option cannot be selected — Amiri renders IndoPak's PUA waqf marks as tofu, which would be worse than not offering the script.

### 5.3 The geometric identity

The signature element, and the thing that makes the app recognizable at a glance. Draw it with **Skia** rather than shipping raster assets, so it stays crisp at any density and can be tinted per surface at runtime.

- **Rub el hizb lattice**: a single 16-vertex 8-pointed star (inner radius = 0.765 × outer) tiled edge-to-edge on an 80 px grid so stars touch tip-to-tip and the negative space forms the four-armed cross, with small diamonds at cross centers. Exact tile path (80×80 viewBox, stroke width 1.25, round joins, no fill):
  `M80 40L68.3 51.7 68.3 68.3 51.7 68.3 40 80 28.3 68.3 11.7 68.3 11.7 51.7 0 40 11.7 28.3 11.7 11.7 28.3 11.7 40 0 51.7 11.7 68.3 11.7 68.3 28.3Z` plus corner diamonds `M0 8.3 8.3 0M71.7 0 80 8.3M80 71.7 71.7 80M8.3 80 0 71.7`.
- Rendered at **opacity 0.16** (dense variant: 52 px tile at 0.13), in the panel's foreground color — gold on ivory, cream on evergreen — always behind content, never tinted to a fixed hex.
- The lattice is a depth device, not a texture: it **fades away from wherever copy sits**. Four fade masks, applied as an alpha gradient multiplied into the pattern layer (values are exact):

  | Variant    | Fade                                                                 | Use                                            |
  | ---------- | -------------------------------------------------------------------- | ---------------------------------------------- |
  | default    | radial, 125% × 125% at 100% 0%: opaque to 30%, transparent by 82%    | general panels; lattice strongest at top-right |
  | fade-top   | linear top→bottom: opaque to 22%, transparent by 96%                 | wide bands with copy at both ends              |
  | fade-edges | radial, 72% × 58% at 50% 46%: transparent at center → opaque at edge | centered stacks; lattice lives in the corners  |
  | fade-left  | radial, 115% × 130% at 0% 0%: opaque to 28%, transparent by 84%      | copy left, calligraphy right                   |
  | flat       | none                                                                 | panels with no copy over them                  |

- **star-8 badge**: the same 8-point star as a clip shape for surah numbers, feature icons, and the app icon. Clip polygon (percent coords): `100,50 85.4,64.6 85.4,85.4 64.6,85.4 50,100 35.4,85.4 14.6,85.4 14.6,64.6 0,50 14.6,35.4 14.6,14.6 35.4,14.6 50,0 64.6,14.6 85.4,14.6 85.4,35.4`, with an inset hairline-outline variant.
- **star-8 outline variant**: because a clip shape eats normal borders, the hairline rule is an inset copy of the same shape sitting under the content — inset 1 px, filled with 12% gold mixed into base-100.
- **Ornament divider**: a horizontal gold rule at 45% opacity on each side of a centered 8 px diamond (a square rotated 45°), 12 px gap.
- **Heading rule**: 40 × 2 px solid gold bar under a section heading, 10 px below the text, left-aligned or centered to match the heading.
- **Gold frame**: card with a 1 px outer border at 45% gold plus a second 1 px hairline inset 5 px at 30% gold — the traditional double-frame. Use sparingly, on hero and share surfaces.
- App icon, splash screen, and notification icon all build from the star-8 mark on evergreen.
- **OS-owned chrome is the one place the mark ships as a raster**, because the OS will not host a Skia canvas: the app icon, splash, notification icon, and — since 6.1 chose a native tab bar — tab-bar icons. All of them are exported from this same geometry by the icon script rather than redrawn, so there is one source of truth. Inside the app the identity is always drawn.

### 5.4 Rules

- No gradients, anywhere, ever (the pattern fade masks are the only exception and they fade opacity, not color).
- Semantic tokens only; no hardcoded hex in components.
- Radii: 16 for cards/sheets, 8 for fields, pill for chips/counters.
- Motion: subtle and physical (Reanimated springs); the counter tap, milestone moments, and audio-highlight are where motion budget goes. Respect the OS reduce-motion setting.
- Touch targets ≥ 44 pt. The counter tap area is most of the screen.

---

## 6. Feature spec

Each module lists its required behavior, then the native upgrades that go beyond what a web build can do.

### 6.1 Tab structure

Settled 2026-08-31. `NAVIGATION.md` carries the engineering consequences; this is the product shape.

Five bottom tabs, fixed, no scroll-away: **Home · Quran · Listen · Prayer · Dhikr**, rendered by the **native** tab bar (`expo-router/unstable-native-tabs`).

| Tab        | Holds                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------- |
| **Home**   | The dashboard of 6.2, plus the way in to Progress (6.7) and, behind a gear, Settings (6.8) |
| **Quran**  | Surah index, the reader in both its views (6.4 translation, 6.11 mushaf page), search, bookmarks |
| **Listen** | Reciters, track lists, playlists, the full player (6.9)                                    |
| **Prayer** | Times, countdown, timetable, qibla, tap-to-log (6.5)                                       |
| **Dhikr**  | Counter (6.3), adhkar sessions, duas, 99 Names (6.6)                                       |

Three decisions inside that, each with a reason worth keeping:

- **No centre action button, and the counter is not the centre.** That layout is inherited from the web app, where the product *was* a tasbih. Tasbihfy on mobile is an all-in-one with no single dominant action, and a tab bar holds destinations rather than actions.
- **No More tab.** Configuration (settings, backup, downloads, credits) sits behind a gear on Home; engagement (progress, streaks) sits on Home itself. Nothing else was left for a More tab to hold, and a More tab is where features go to die.
- **Dhikr is one tab covering four web sections** — counter, adhkar, duas, 99 Names. They are one mental category; only a web nav bar has room to separate them.

**Listen is promoted to its own tab**, at the accepted cost of splitting "I want Quran" across two tabs. Listening is a distinct daily habit, often with the screen off, rather than a mode of reading. What keeps the split from fragmenting is that both tabs drive **one** playback engine owned above the tab bar: pressing play in the reader populates the mini-player and stays in the reader, and opening Listen afterwards shows that same session already running.

**Personalisation moves Home, never the shell.** Onboarding (6.12) asks which practices matter to the user, and the answer reorders Home's cards and decides which reminders exist. It does not reorder, hide, add, or preselect a tab. Three reasons, and any one is enough: Android caps the bar at five items so there is no room to vary it, Apple's guidelines want a tab bar stable enough to build a mental model on, and dynamically changing the set remounts the navigator and loses every tab's state. Home is the dashboard and the right place for everything that varies by person; the five destinations are the same for everyone.

A **persistent mini-player bar** sits above the tab bar whenever Quran audio is active (playing or paused) — reciter thumbnail, surah name, play/pause, tap to expand into the full player (6.9). It survives navigation everywhere except inside the reader for the surah currently playing, where the reader's own controls take over. On iOS 26 this is the native tab-bar accessory; elsewhere it is composed manually, which `NAVIGATION.md` records as the open engineering risk of choosing native tabs.

### 6.2 Home

Required: today strip (dhikr count, streak, resume session), next-prayer countdown + compact timetable, prayer check row, seasonal/time-aware adhkar suggestion (morning adhkar in the morning, nightly recitations after maghrib — reuse the sunset-aware logic), hadith of the day, quick links, nightly recitations checklist card.

Mobile: everything renders from local data instantly; greeting varies with the Islamic time of day; Hijri date shown alongside Gregorian.

**Home is the one screen that differs per person.** The practices chosen at onboarding (6.12) set which cards appear and in what order, and today's progress ring and streak come from the rollup in 4.4 — one row read, because Home renders without a skeleton (section 9) and mounts on every cold start (6.1). Resume is a first-class slot here: reading, listening and adhkar each offer their own, since cutting the friction of *restarting* does more for return visits than any milestone.

### 6.3 Dhikr counter

Required: saved dhikrs with Arabic/transliteration/target, tap-anywhere counting, circular progress, milestones at 25/50/75/100% with encouragement messages, confetti on completion, vibration toggle, per-day progress + streaks, temp/preset dhikrs (SubhanAllah 33, etc.).

Mobile upgrades:

- **Real haptics**: expo-haptics light impact per tap, success pattern at target — much better than `navigator.vibrate`.
- Sessions autosave locally on every tap — SQLite is fast enough that no debounce or flush-queue machinery is needed, and a killed app never loses a count.
- Optional tap sound (off by default).
- Landscape-agnostic; one-handed reach; counter never blocked by system UI.

**Ruled out: volume-button counting and count-with-screen-off.** Both were specified here and both are struck, permanently.

The volume buttons are a system control with one meaning, and this app is also a Quran player (6.9) — a volume press during a recitation has to change the volume, not add a tasbih. Repurposing them makes the app fight the OS for a control the user did not lend it, it is undiscoverable to everyone who is not told, and app-store review is hostile to software that alters the behaviour of the standard switches. "The physical tasbih mode users actually want" was an assumption, not a finding.

Screen-off counting goes with them: without the volume buttons there is no way to count a screen that is off, and a wake lock is the opposite of the feature rather than half of it — it keeps a bright screen on and burns battery. The count, the ring and the milestones are what the screen is for. A user who wants to count without looking has a tasbih in their hand already, and the app should not pretend to replace it.

### 6.4 Quran reader

Required: surah index with search and continue-reading card; ayah cards with the 4 scripts, multi-translation display, transliteration toggle, verse-number toggle; word-by-word with tappable words; tafsir viewer (switchable source); bookmarks; last-read tracking; in-reader settings drawer (Translations / Display / Audio tabs, script picker with live previews, reset-to-defaults); audio with reciter choice, playback speed, repeat off/verse/surah, autoplay-next, auto-scroll to playing ayah, **word-level highlight synced to timestamps**; ayah share cards; search.

Mobile upgrades:

- All reading data local (section 4); search is local FTS5 over Arabic (diacritic-insensitive) + translations.
- **Background audio** with lock-screen / notification controls and interruption handling (calls, other apps).
- Audio downloads per surah/reciter with an offline indicator per surah.
- Verse actions on long-press (play from here, bookmark, share, tafsir, copy) as a native context sheet.
- Reading position restored per surah, not just globally.
- Juz/hizb/page navigation in the jump drawer, plus a "go to ayah" quick input.
- **Mushaf page mode is the reader's second view, specified in 6.11** — same tab, same last-read pointer, same bookmarks, same audio engine, switched by a mode toggle in the reader header. It is not a separate reader.
- v2: memorization mode (hide ayah / repeat ranges / A-B loop).

### 6.5 Prayer times

Required: today's five times + next-prayer countdown, monthly timetable, qibla compass with live heading and alignment indicator, calculation-method note, tap-to-log prayers with streak, location by GPS or manual city search with a saved location.

Mobile upgrades — this module changes the most:

- **On-device calculation with the `adhan` library.** No prayer-times API, no cache tables, no server: times for any date and any location, instantly, offline. The method is picked from the user's country on first run and overridable thereafter. Default mapping:

  | Region                                   | Method                                                | Asr      |
  | ---------------------------------------- | ----------------------------------------------------- | -------- |
  | Pakistan, India, Bangladesh, Afghanistan | Karachi (Univ. of Islamic Sciences)                   | Hanafi   |
  | Saudi Arabia                             | Umm al-Qura                                           | Standard |
  | UAE                                      | Dubai                                                 | Standard |
  | Qatar / Kuwait                           | Qatar / Kuwait                                        | Standard |
  | Egypt and much of Africa                 | Egyptian General Authority of Survey                  | Standard |
  | Turkey                                   | Diyanet                                               | Standard |
  | Iran                                     | Tehran (Institute of Geophysics)                      | Standard |
  | Singapore, Malaysia, Indonesia           | Singapore / MWL                                       | Standard |
  | North America                            | ISNA (offer Moonsighting Committee as an alternative) | Standard |
  | Everywhere else                          | Muslim World League                                   | Standard |

  Hanafi Asr is the default only in Hanafi-majority countries, and stays user-switchable everywhere. Also expose per-prayer minute adjustments and a high-latitude rule (middle of the night / one-seventh / angle-based) for users above ~48°, where Fajr and Isha otherwise degrade. Show a short in-app note naming the active method — this is the single most common source of "your times are wrong" complaints.

- **Adhan / notification per prayer**: per-prayer toggle, sound choice (full adhan, short tone, silent banner), pre-prayer reminder (e.g. 15 min before). Scheduled as local notifications in a rolling window (iOS caps pending notifications at 64, so schedule ~10 days and refresh on app open / background task).
- **Habit reminders anchor to a prayer, not to a clock time** — "after Fajr", "after Isha", "before Maghrib" rather than "21:00 daily". This is the single feature that most benefits from computing times on device: the reminder tracks the seasons and survives travel with no work at all, and it arrives when the user is already in a practising frame of mind instead of mid-meeting. They share the same rolling-window scheduler as the prayer notifications and count against the same iOS cap of 64, so both are scheduled together rather than by two subsystems that do not know about each other.
- Qibla via magnetometer + true-heading correction, with a calibration prompt and an accuracy hint; haptic tick when aligned.
- Manual-city geocoding needs one online search, then the coordinates are stored and everything is offline thereafter. Multiple saved locations (home / travel) with quick switch.

### 6.6 Duas, adhkar, 99 Names

Required: Hisnul Muslim browser with favorites; a unified "Adhkar" library covering morning adhkar, evening adhkar, Ayatul Kursi, durood shareef, the last two ayahs of Al-Baqarah, and the nightly recitations checklist (Al-Ikhlas / Al-Falaq / An-Nas, Ayatul Kursi, last two of Baqarah); 99 Names index + detail; share cards for all of these.

Mobile: adhkar sessions with built-in repeat counters per item (tap through "3×" items with haptics, auto-advance), and completion feeding the daily streak.

### 6.7 Progress, habits and motivation

Settled 2026-08-31, after looking at how Quranly does it — personalised daily targets that adapt to pace, a streak, challenges (Ramadan, Friday recitation, nightly recitation, levelled tiers), and progress counted in verses, pages, time and accumulated hasanat.

This is a product-ethics question as much as a retention one, because the thing being tracked is worship. One rule settles most of it:

> **Count what the user did. Never score what it was worth.**

Pages read, days consistent, juz completed, prayers logged — those are facts about behaviour, and showing them back is honest. Points, levels, tiers and **accumulated hasanat** are the app assigning spiritual value, which it has no standing to do.

The hasanat counter is excluded specifically, and not out of squeamishness. It derives from the hadith of ten rewards per letter, and turning that into a running total makes *letters per minute* the optimisation target — the exact opposite of what a word-by-word reader with four translations and a tafsir pack exists for. It also puts the app in the position of issuing receipts for worship, which is the thing most likely to offend the users who care most.

#### What a day is

**The habit day runs Fajr to Fajr.** Prayer times are computed on device (6.5), so unlike a generic habit app this one can afford a correct boundary rather than midnight. It matters in both directions: all five prayers stay in one bucket, and Isha prayed at 1 a.m. counts for the night it belonged to instead of starting a new day.

This is **not** the same boundary as the Hijri date, which turns at Maghrib and already has sunset-aware logic in 6.2. Two boundaries, two purposes; conflating them is a bug, and the ledger's `day_key` (4.4) is the Fajr one.

#### Per-practice, not global

The app is five practices, not one. A single global streak would be either trivial ("opened the app") or punishing ("did everything"), so each practice the user chose at onboarding carries its own small daily target, and the streak counts days where they met **their own** minimum. Someone who picked only dhikr has a dhikr streak, and nothing on Home implies they are failing at four other things.

Targets adapt to actual pace, as Quranly's do, but **asymmetrically: they fall quickly after a bad week and rise slowly after a good one.** Adaptive difficulty that climbs as eagerly as it drops is how a habit app turns into a source of guilt.

Defaults are deliberately tiny — one page, three minutes, 33 dhikr. The low bar is the actual insight of this category, not the streak.

#### Streaks that do not shame

- Best and current are shown **together, permanently**: "best 40 · now 2". A broken streak is a fact, not a verdict.
- No loss-aversion notifications. Nothing ever says "don't lose your streak".
- No streak repair, and certainly none sold — monetising guilt about worship is out of the question.
- A missed day is not announced. The weekly reflection below is where absence is allowed to be visible, once, quietly.

#### Khatma

The strongest long-horizon motivator, and unlike a badge it is a real religious milestone rather than an invented one. Track progress toward a full completion, with pace ("at this rate, 87 days"), the count of khatmas finished, and the option to run one against a plan. Measured in ayahs until mushaf layout stage 1 lands in M3, in pages after — which is a second reason to keep stage 1 in M3, since "page 47 of 604" is far more legible than an ayah count.

#### Plans and challenges

Mostly a frame over content this spec already has: Friday's Al-Kahf, the nightly Al-Mulk and As-Sajdah, the Al-Ikhlas / Al-Falaq / An-Nas checklist of 6.2 and 6.6, and Ramadan's juz a day. A plan is a small object — a target, a window, and progress against the ledger — and it drives **reading and listening equally**, since 6.9's built-in collections are the same content.

#### The lattice year

The heat view this section always wanted, drawn in the app's own geometry rather than as generic squares: one rub el hizb star per day, filled to the day's completion. `lattice.tsx` already tiles the stars edge-to-edge, so this is the identity of 5.3 doing work no badge can.

#### Milestones named for what they are

First khatma, a juz memorised, a surah completed, 40 days of Fajr. Real markers, not Bronze / Silver / Gold. This extends the existing 25/50/75/100% milestones on the counter (6.3) rather than replacing them.

#### The weekly reflection

A quiet weekly summary — "this week: 4 days, 12 pages, 3 surahs" — instead of daily prompting. Once a week outperforms every day and costs no goodwill, and it is the one place a gap in the record is allowed to be shown.

#### Ruled out, permanently

Leaderboards and friend comparison (riya, and they were already out); loss-aversion notifications; streak repair, paid or otherwise; counting app opens or time-in-app as progress, which optimises for the wrong thing; and any total that claims to measure reward.

### 6.8 Settings

Everything the web exposes: theme (system/light/dark), Arabic font family + sizes, script, translations, transliteration/verse-number toggles, reciter + audio behavior, vibration, reminder settings — plus notification per-prayer config, download/storage manager, backup & restore (section 7), language, and the credits/licenses screen.

Plus everything onboarding sets, because onboarding is skippable and this is where the people who skipped it must be able to find the same choices (6.12): which practices are on Home and in what order, the daily intention per practice, and the prayer each habit reminder is anchored to. A "start over" that re-runs onboarding belongs here too — it is cheaper than making every individual setting discoverable.

### 6.9 Listen — the Quran media player

A first-class listening experience, structured like a music app but purpose-built for Quran. This is a separate surface from the reader (6.4): the reader is for _reading with audio_; Listen is for _listening_, possibly with the screen locked or the phone in a pocket. Both surfaces drive **one shared playback engine and queue** — a single audio instance owned by an app-level provider, never one player per screen — so starting audio in the reader populates the mini-player and vice versa, and two screens can never fight over the speaker.

**Browse.** The Listen tab's home (6.1): reciter picker (grid of reciter cards with image + name in Arabic and Latin), then that reciter's 114 surahs as a track list with durations and downloaded/offline indicators. Built-in collections play as playlists: Juz 1–30, Juz 'Amma, Al-Kahf (for Fridays), Al-Mulk & As-Sajdah (night), Ayatul Kursi + last two of Baqarah, plus user-created custom playlists (any ayah ranges, reorderable).

**Full player screen.** Opens from the mini-player or any play action:

- **Reciter image as artwork**, large, framed in the design language (see sourcing note below), on the evergreen `neutral` panel with the star lattice behind it — unmistakably Tasbihfy, not a generic music player.
- Surah name (Arabic calligraphic + Latin), reciter name, ayah counter (e.g. "Ayah 45 of 286").
- Scrubber with elapsed/remaining; **ayah-aware seeking** — small tick marks or a "previous/next ayah" pair alongside the usual ±10 s, powered by the segment timestamps.
- Play/pause, next/previous surah in queue, playback speed, repeat (off / ayah / surah / playlist).
- **Sleep timer** (15/30/60 min, end of surah, end of playlist) — essential for people who sleep to recitation.
- Queue sheet: upcoming surahs, reorder, add/remove.
- **Optional text panel** (the "lyrics view"): a toggle on the player flips the artwork area to scrolling Quran text — current ayah centered and highlighted (word-level highlight using the same segment data as the reader), previous/next ayahs dimmed above and below, with an optional single translation line under the Arabic. Script, font size, and translation follow the reader's settings. Tap any visible ayah to seek to it. State (text vs artwork) is remembered.
- Ayah long-press in the text panel: bookmark, share card, open in reader.

**System integration.** Background playback; lock-screen and notification controls with reciter artwork and surah title; correct interruption handling (calls, navigation prompts, other media apps); Bluetooth/headset button support; position memory per surah per reciter. Android Auto / CarPlay browse-and-play in v2 — listening in the car is a top use case.

**Reciter images.** There is no licensed central source for reciter photographs, and shipping scraped photos is a rights problem. Two-track approach: (1) commission or design a consistent set of **star-8-framed portrait illustrations / calligraphic monograms** per reciter as the shipped default — it's on-brand and side-steps rights entirely; (2) where an actual photograph with clear permission exists (some reciters' estates and official sites allow it), use it. Never block the feature on photos; the monogram set is the baseline.

### 6.10 Voice & AI — Tarteel-class features

Tarteel's signature is speech recognition tuned for Quran recitation. Their app itself is closed, but they have open-sourced the building blocks: **`tarteel-ai/whisper-base-ar-quran`** and **`whisper-tiny-ar-quran`** on Hugging Face (Whisper fine-tuned on recitation) and the **`everyayah`** recitation dataset. That makes Tarteel-class features buildable in-house, running fully on-device via whisper.cpp or ONNX Runtime (tiny/base-size models are phone-friendly). ⚠️ The model cards don't state a license — verify redistribution terms with Tarteel before shipping anything built on them; if unclear, fine-tune our own on openly licensed recitation data instead.

Phased, because each step is a product in itself:

1. **Voice search — "Shazam for Quran" (v2).** Hold a mic button, recite or play any ayah, the app transcribes on-device and matches it against the local text index, then jumps to that ayah in the reader. High wow-factor, modest engineering (transcribe → fuzzy-match against diacritic-stripped local FTS index), fully offline. This is the first AI feature to ship.
2. **Follow-along mode (v2.x).** While the user recites, the app tracks their position and auto-advances the highlighted ayah/page — hands-free reading, and the natural companion to memorization review.
3. **Memorization mode with mistake feedback (v3).** Hide-the-ayah recall practice with peek, A-B looping, and spaced repetition per ayah range; the recognizer flags skipped/wrong words after each attempt. Feedback stays humble in tone — recognition of tajwid-heavy recitation is imperfect, and the app should say "check this word," never "you're wrong." Accuracy bar for launch is high; ship only when false-positive rates are genuinely low, because wrong corrections on Quran recitation destroy trust faster than any bug.

Hard rules: all audio processing on-device, nothing recorded or uploaded, mic permission requested only when the user first taps a voice feature, with an explainer. Voice features never gate anything — the app is complete without them.

### 6.11 Mushaf page mode — reading the printed page

**Why this earns its own section.** For a hafiz, memorisation is spatial: an ayah is remembered as being three lines down on the left-hand page, and revision depends on that position never moving. A reflowing ayah-card reader destroys the thing memorisation is built on. Page mode is the difference between an app someone can revise from and one they can only look things up in. It is also simply how a large share of readers read — including the subcontinental readership that 4.2's IndoPak script default already points at.

**It is a second view, not a second reader.** Same Quran tab, same last-read pointer, same bookmarks, same playback engine and queue; a mode toggle in the reader header flips between the translation view (ayah cards, 6.4) and the page view. Switching modes lands on the same ayah, never at the top of the surah.

#### The data

QUL publishes **12 mushaf layouts** — KFGQPC V1 (1405H), V2 (1421H) and V4 (1441H), a Nastaleeq 15-line, Mushaf Qatar, Digital Khatt, and IndoPak layouts at 9, 13, 15 and 16 lines from Taj and Qudratullah. Each SQLite export is two tables. This schema is taken from QUL's own exporter (`lib/exporter/export_mushaf_layout.rb`), not inferred:

| Table   | Columns                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------ |
| `info`  | `name`, `number_of_pages`, `lines_per_page`, `font_name`                                          |
| `pages` | `page_number`, `line_number`, `line_type`, `is_centered`, `first_word_id`, `last_word_id`, `surah_number` |

One row per **line**, not per page. `line_type` is `ayah`, `surah_name` or `basmallah`: ayah lines carry a word range and no surah number, surah-name lines carry the surah number and no range, basmallah lines carry neither.

**The layout joins straight onto what we already ship.** `first_word_id` and `last_word_id` are QUL `word_index` values, and `words.id` in `quran.db` **is** the QUL `word_index` (4.2). No id mapping, no second copy of the text — and because those are the same word ids the audio segment timestamps key on, word-level highlight works in page mode with no extra data.

**Page number is a property of the layout, not of the ayah.** This corrects an assumption left in the pipeline notes, which proposed a `page` column on `verses`. The layouts genuinely disagree — a 15-line Madani is 604 pages and the 13- and 16-line IndoPak mushafs are neither 604 nor each other — so there is no single page number an ayah has. A verse's page is derived: the `pages` row whose word range contains that verse's first word, in whichever layout is active. Two people reading the same ayah in different layouts are on different pages and both are right. Anything that stores a position — last-read, bookmarks, widgets, deep links — stores the **verse key**, and renders a page number only for display.

#### Rendering is glyph-based, not text-based

A printed mushaf page is justified by hand: every line is stretched to the full measure by choosing letter forms, not by adding word spacing. That cannot be reproduced by laying out Unicode text, which is why QUL ships **glyph fonts** (QPC V1, V2, and V4 Tajweed, all tagged "page by page") where each page has its own font file and each word is a codepoint that only that page's font maps. Page mode therefore needs three things per layout: the line table above, a per-word **glyph code** script, and the page fonts. Surah-name lines use the matching surah-name font rather than being typeset from text.

Consequences worth stating before anyone builds it:

- **Nothing on a rendered page is real text.** The glyphs are private-use codepoints. Selection, copy, share and search must all resolve through the word ids in the line table back to the Unicode text in `verse_texts` — never scrape the rendered page.
- **Page mode is not accessible.** A screen reader gets nothing from PUA glyphs. The ayah-card reader stays the accessible path, and every ayah action in page mode offers "open in reader". This is a hard requirement of 9's accessibility line, not a nicety.
- **The page is fixed geometry.** Font size is set by page width, not by the reader's Arabic size slider; the slider is hidden in this mode rather than silently ignored. Small screens scale the whole page down and offer double-tap-to-zoom.
- **Dark mode inverts the ground, never the glyphs.** Ink stays ink on the ivory/evergreen grounds of 5.1, in keeping with 5.4's no-gradient rule.

#### Two shipping stages

The split matters because the two halves have completely different costs.

1. **Layout data — small, bundle it.** One layout's line table is a few hundred KB. Shipping the Madani V2 layout in `quran.db` immediately buys real page numbers, page-based jump navigation, "page 302" in the reader header, per-page bookmarks, and juz/hizb/page coherence — all without a single font file. This belongs in the base install.
2. **Page rendering — big, make it a pack.** Hundreds of per-page font files plus the glyph-code script, tens of MB per layout, downloaded per layout from the same manager as audio and tafsir (4.3). Madani V2 first, IndoPak 16-line second because it pairs with the IndoPak default.

#### Interactions

Horizontal paging, **right-to-left** — swiping left advances, as in the physical mushaf. Page turn is a flat cross-fade or slide, no page-curl skeuomorphism. Header carries surah, juz, hizb and page; footer carries the page number in the gold double-frame of 5.3. Tap a word for the ayah action sheet (play from here, bookmark, tafsir, share, copy, open in reader), long-press for word-by-word. Playback highlights the current word in place and turns the page when the recitation crosses a page boundary. The jump drawer gains a page input alongside surah, juz and hizb. Sajdah lines are marked in the margin, as the print does.

### 6.12 Onboarding & personalisation

A first run that personalises the app without becoming a wall. Four rules hold whatever else changes:

1. **It never blocks.** Every screen is skippable, and skipping leaves the app fully usable on the defaults 4.2 already infers.
2. **No account, ever, at any point** (section 9). Nothing here goes off the device.
3. **It works offline**, like the rest of the app — location is the only step that benefits from a network, and it degrades to a manual city or to being asked later.
4. **Everything it sets is changeable in Settings** (6.8), and Settings is where it is repeated for people who skipped.

It asks only where a wrong guess is expensive or where the answer changes what the user sees. Five screens:

| Screen | Why it earns a slot |
| --- | --- |
| **The promise** | Offline, no ads, no account, no tracking, no data leaving the device. This is a genuine differentiator in this category, and stating it once buys trust for everything after. |
| **Location → calculation method** | 6.5 calls the method *the single most common source of "your times are wrong" complaints*. Confirming the inferred method costs one screen and prevents the top support issue. **Notification permission is not requested here.** |
| **What brings you here?** | Multi-select over the five practices. This is the personalisation core: it sets `profile` (4.4), which orders Home's cards and decides which goals and reminders exist. |
| **Your daily intention** | One small target per chosen practice, defaults deliberately tiny (6.7). Framed as an intention rather than a goal — it is more accurate and it reads as an invitation instead of a contract. |
| **Reminders** | Anchored to a prayer, not a clock time (6.5). **Notification permission is asked here**, in context, behind the custom explainer section 9 requires — the user has just chosen to be reminded, which is the only honest moment to ask. |

**What is not asked.** Script, translation and reciter stay silently inferred from locale, as 4.2 already specifies. Asking someone to choose between Uthmani and Imlaei before they have seen either is a question they cannot answer. Surface it later as a dismissible card on the reader once they have actually read something, and learn the reciter from what they play rather than asking at all.

**What personalisation actually changes**: the order and presence of Home's cards, which goals exist, which reminders are scheduled, and which adhkar are suggested. It does **not** change the tab bar — see 6.1 for why that line is drawn where it is.

---

## 7. Backups & sync

Two independent layers; both on by default where possible.

1. **Automatic local snapshots.** Daily: copy the user DB to an app-managed snapshots folder (keep 7). Weekly: keep 4. Snapshot on app background via a background task; each is small (KBs–low MBs). The user DB and snapshots live in Documents so **OS device backups (iCloud / Google backup) carry them for free**; downloaded audio/packs are marked excluded so backups stay small.
2. **Manual export / import.** One-tap export of a single backup file (JSON or the SQLite file) to the OS share sheet → Files/Drive/anywhere; import validates and merges (per-row `updated_at`, never silently overwrite newer local data). This is the user's escape hatch and migration path between devices without an account.
3. **Account sync (optional).** Sign in via Better Auth (`@better-auth/expo`) against the same backend that serves tasbihfy.com, so existing accounts work and data is shared across web and mobile. Sync dhikrs, sessions, daily progress, prayer log, bookmarks, and favorites using the per-row `updated_at` resolution from 4.4. A guest who signs in with existing local data has it migrated up to the account, never discarded.
4. **Restore UX.** Settings → Backup shows last snapshot time, snapshot list with restore, export, import. Restoring makes a safety snapshot first.

---

## 8. Widgets & OS integration

- **Widgets (v1.x, soon after launch):** prayer times widget (next prayer + countdown; medium: all five), and a **today widget** carrying the day's progress and streak from the `daily_summary` rollup of 4.4. Android via react-native-android-widget, iOS via WidgetKit target.
  A widget is the best retention surface this app has, precisely because it is the opposite of a notification: it is glanceable, it is there because the user chose to put it there, and it never interrupts. It reads one rolled-up row, which is what makes it cheap enough for a widget timeline in the first place. Note the App Group requirement in `src/storage/kv.ts` — the extension needs to reach the same MMKV store, and the same applies to the user DB.
- **iOS Live Activity** for the next-prayer countdown (v2).
- **Quick actions** (long-press app icon): New dhikr session, Continue reading, Qibla.
- **Deep links**: Universal Links / App Links for tasbihfy.com paths (`/quran/<surah>`, `/duas/...`, `/99-names/...`), so shared web links open directly in the app when it is installed.
- **Share target**: accept text shared from other apps to create a dhikr.
- App respects system font scaling, RTL system locales, and dark mode.

---

## 9. Quality-of-life & UX patterns (the "best app" checklist)

- **Cold start under ~1.5 s to interactive**; last screen restored.
- Skeletons only where a download is genuinely pending; local content renders synchronously.
- Every list remembers scroll position.
- Hijri date support throughout (with the ±1 day adjustment setting Muslims expect).
- Ramadan awareness: suhoor/iftar countdown on Home during Ramadan (derived from Fajr/Maghrib — no extra data needed).
- Sensible empty states with one clear action (e.g. empty dhikr list offers the classic presets).
- Confirm-before-destroy for dhikr/session deletion, with undo snackbar where cheap.
- No account walls, no rating nags in the first week, no notification pre-permission until the user turns something on that needs it (ask in context, with a custom explainer first).
- **Motivation is counted, never scored** (6.7). The app may show a user what they did; it may never tell them what it was worth. No points, tiers, levels, leaderboards, hasanat totals, loss-aversion streak prompts, or paid streak repair — the last two being dark patterns anywhere, and worse when the habit is worship.
- Privacy: no third-party analytics SDKs in v1; if analytics later, self-hosted/aggregate only. Location never leaves the device except the manual-city geocode query.
- Accessibility: VoiceOver/TalkBack labels on the counter and player, dynamic type, reduce-motion honored (confetti becomes a static celebration).
- Error tone: calm and specific ("Audio for this surah isn't downloaded yet") — never raw errors.
- App works fully in airplane mode from first launch; test this as a release gate.

---

## 10. Milestones

1. **M1 — Foundation** _(complete)_: Expo project, design system (tokens, Skia patterns, star-8, typography), tabs, bundled SQLite pipeline + Quran text rendering for all 4 scripts.
   - Done: Expo SDK 57 project and dependency set; design tokens and palettes; typography and font loading; the Skia lattice, star-8 badge, and ornaments; theme provider with persisted light/dark; `app.json` and permission plugins; lint, typecheck, and a passing Android bundle.
   - Done: the QUL data pipeline (`data/`), producing `assets/db/quran.db` with all four scripts, word-by-word, translations, metadata, and the FTS5 search index.
   - Done: all 23 QUL resources downloaded and built into `assets/db/quran.db` (38.8 MB), verified by `npm run data:verify`; the Uthmanic Hafs and IndoPak fonts from 5.2 now ship.
   - Done: the runtime layer over `quran.db` — open, query, search, reading preferences (`src/quran/`).
   - Done: the 6.1 tab structure decided and built — five native tabs, one stack each, tab icons generated; consequences recorded in `NAVIGATION.md`.
   - Done: the reader — surah index, ayah cards in all four scripts, translations, transliteration, word-by-word, and the display sheet that switches between them.
   - Nothing remaining. What 6.4 still lacks — bookmarks, tafsir, jump drawer, audio, share cards — is M3 by design.
2. **M2 — Counter + Home** _(complete)_: dhikr CRUD, counting with haptics, streaks/daily progress, Home dashboard.
   - Done: the writable user DB and the activity ledger (4.4), in `src/user/` — the whole of 4.4's table list in one migration, the Fajr-to-Fajr `day_key`, and the rollup written in the same transaction as the row that changed it.
   - Done: the counter (6.3) — tap-anywhere counting with haptics, the Skia ring and star-8 marker, milestones, confetti, per-tap autosave, dhikr CRUD and the shipped preset set.
   - Done: the habit machinery of 6.7 that does not depend on other milestones — per-practice goals with asymmetric adaptation, the Fajr-to-Fajr day boundary, streaks derived from the ledger, and the lattice year.
   - Done: Home and Progress (6.2, 6.7) — the one-row read, per-practice rings and streaks, resume slots, the fortnight strip and the full year.
   - Done: onboarding minus its prayer screens (6.12) — the promise, the practice picker and the daily intention. Location, calculation method and reminders wait for M5, when there is a prayer engine to configure.
   - Remaining: the optional tap sound (6.3), listed in section 0's gaps. Everything else in 6.2 that Home still lacks — the prayer countdown, the adhkar suggestion, the hadith of the day — is M5 and M6 by design.
3. **M3 — Quran complete** _(complete)_: translations, word-by-word, tafsir pack, bookmarks/last-read, in-reader audio with downloads + word highlight, share cards, search, and **stage 1 of mushaf page mode** (6.11) — one bundled layout, so page numbers, page navigation and per-page bookmarks exist without any font download.
   - Done: reading writes to the ledger, through a two-second dwell so that scrolling past an ayah is not reading it — which is what makes the reading streak, the page count and **khatma tracking** (6.7) possible. Khatma is on Progress, measured in pages where a layout is bundled and in ayahs otherwise.
   - Done: the shared playback engine of 6.9, mounted above the tabs, with ayah-level streaming, cache-as-you-play, per-surah downloads, word-level highlight from the reciter's own timings, repeat, speed and follow-along. The player claims what it recites so the reader does not double-count it (4.4).
   - Done: the download manager of 4.3 — per-item progress, pause/resume, retry, Wi-Fi only, and a storage screen with per-pack delete — carrying tafsir packs the app builds on the device and audio per surah per reciter.
   - Done: the reader's remaining surfaces — verse actions on long-press, the tafsir viewer, bookmarks, the jump drawer with a page tab, go-to-ayah, verse search, ayah share cards, and the Text / Display / Audio settings drawer.
   - Done: layout stage 1 in the pipeline (`mushaf_layouts`, `mushaf_lines`, and a derived `verse_pages`) and page mode as the reader's second view.
   - Done, after the fact: the Madani layout is bundled (9,046 lines, 604 pages, every ayah mapped), so page mode is live rather than switched off. The reciters' audio URLs and word timings are bundled too, at ~1.4 MB each, which removed the last third-party API from playback.
   - Remaining: only one reciter and one layout have actually been downloaded, so the picker is a list of one and IndoPak readers get the Madani page numbers — see section 0's gaps.
4. **M4 — Listen**: full media player (player screen, mini-player, queue, playlists, sleep timer, lock-screen/background, streaming + downloads, optional text panel), reciter artwork set.
   - Listening writes to the ledger too, against the same goals — a juz listened to is a juz.
5. **M5 — Prayer**: adhan-lib calculation, notifications/adhan, qibla, tracker, monthly view.
   - Completes onboarding (6.12) with its location and calculation-method screen, and adds **habit reminders anchored to prayers** (6.5) on the same scheduler as the adhan notifications, sharing the iOS cap of 64.
   - The Fajr-to-Fajr day boundary of 6.7 becomes exact here. Until this milestone it falls back to a fixed local hour, which is worth knowing when reading any streak recorded before it.
6. **M6 — Content library**: duas, adhkar sessions, 99 names, nightly recitations.
   - **Plans and challenges** (6.7) — Ramadan's juz a day, Friday's Al-Kahf, the nightly recitations — land here, because this is the milestone where the last of their content exists. They are a thin frame over 6.9's collections and this section's checklists, not a new subsystem.
7. **M7 — Backups, sync, polish**: snapshots, export/import, Better Auth sync, settings, storage manager, accessibility pass, airplane-mode gate.
   - The **weekly reflection** (6.7), and the pass over onboarding once every practice it offers actually exists. The activity ledger is append-only, so it is the easiest part of sync to get right — rows are never edited and the merge is a union.
8. **M8 — Launch**: store assets, quick actions, deep links; widgets in the first post-launch update. Work through section 11 before submitting — and note that Play's closed-testing requirement adds **3+ weeks of calendar time** that has to start during M7, not at the end of M8.
9. **Post-launch**: **stage 2 of mushaf page mode** (6.11) — the glyph-font packs and the page renderer, the first thing to ship after launch because it is what makes the app usable for revision; then voice search (6.10 phase 1), Android Auto / CarPlay, Live Activities, and finally follow-along and memorization mode, both of which sit on top of page rendering.

---

## 11. Store review — known traps

Researched August 2026. Both stores change policy often; re-check the primary sources in 11.6 before each submission cycle. Everything below is written against _this_ app's configuration, not as a generic checklist.

### 11.1 Already latent in the repo — fix before any submission

- **`UIBackgroundModes: ["audio"]` is declared in `app.json`, and as of M3 audio genuinely ships.** The in-reader player configures a background-capable audio session and claims the lock-screen controls, which is what makes the declaration valid — the trap was only ever that a reviewer backgrounds the app, hears nothing, and rejects under Guideline 2.5.4. **What is still owed is the evidence:** nobody has backgrounded the app on a device and confirmed playback continues. Keep 11.5 item 3 on the gate, and do not submit until it passes on hardware. If audio ever has to be pulled from a build, the key comes out with it.
- **`expo-location` is configured with a when-in-use string only. Keep it that way.** Background location triggers Play's prominent-disclosure flow and a separate review with a demo video. Prayer times need one foreground fix (6.5); nothing here requires background location, and adding it would be a large, self-inflicted review cost.

### 11.2 Apple

- **Guideline 4.3 (spam / duplicate) is our single highest risk.** Quran apps are a crowded category, and Apple rejects entries that read as another instance of an existing concept. The defence is the product itself — fully offline including all four scripts, on-device prayer calculation, the Listen surface, the dhikr counter — and store metadata that leads with those rather than with "Quran app". Never ship near-identical variants under separate bundle IDs.
- **Guideline 2.1 (completeness).** More rejections come from this than from any policy clause. The reviewer must reach core value within a minute or two. Guest-first (principle 3) already helps: there is no login wall and no demo account to go stale. What matters is that a cold launch on a clean device reaches a working counter and a readable surah with no network.
- **iPad rendering, despite tablets being a non-goal (section 2).** Apple rejects apps whose layout breaks on iPad even when iPhone is the target. "Don't break on tablets" is therefore a release gate, not an aspiration — check the reader, counter and player at iPad width before submitting.
- **Privacy manifest (`PrivacyInfo.xcprivacy`), required since May 2024.** Declare the union of required-reason APIs used by the app _and_ its dependencies via `ios.privacyManifests` in the app config. Our stack touches several: MMKV and anything using `AsyncStorage` hit `UserDefaults`; `expo-file-system` and `expo-sqlite` hit `FileTimestamp` and `DiskSpace`. A missing category surfaces as `ITMS-91056` at upload, before review even starts.
- **Account deletion, Guideline 5.1.1(v).** The moment optional accounts land (7.3), in-app account deletion becomes mandatory — deactivation is explicitly not sufficient. Build it in the same milestone as sync, never after.
- **Sign in with Apple.** Only required if third-party social login is offered. Better Auth with email is fine on its own; adding Google or Facebook login obliges us to offer Sign in with Apple alongside it.
- **EAS Update and Guideline 2.5.2.** Over-the-air updates may fix bugs and ship content, but must not change the app's primary purpose or introduce features that were never reviewed.
- **Encryption compliance.** `ios.config.usesNonExemptEncryption: false` is already set and is correct for HTTPS-only traffic. It stops being correct if SQLCipher is ever enabled on `expo-sqlite`.
- **Notifications may not be used for advertising.** Prayer and dhikr reminders are fine; nothing promotional.

### 11.3 Google Play

- **The 12-tester rule gates the launch timeline, not just the build.** Personal developer accounts created after 13 November 2023 must run a closed test with **at least 12 testers opted in for 14 continuous days** before applying for production access; approval then takes up to about 7 days, and Google now checks that those testers actually used the app. Organisation accounts are exempt. **This is 3+ weeks of calendar time that M8 has to budget for** — start the closed test while polish is still in progress.
- **Exact alarms for prayer notifications.** `USE_EXACT_ALARM` is restricted to alarm-clock and calendar-class apps; a prayer-times app has a plausible claim, but it is a reviewer's judgement call and misuse is a documented rejection. Prefer the user-grantable `SCHEDULE_EXACT_ALARM`, and design the scheduler so that losing exact alarms degrades to a slightly less precise notification rather than breaking the feature.
- **Foreground service types (Android 14+).** Background audio requires `FOREGROUND_SERVICE_MEDIA_PLAYBACK` plus `foregroundServiceType="mediaPlayback"` in the manifest **and** a declaration in Play Console under Policy → App content, with a description and a demo video. Missing the Console half is a rejection even when the manifest is correct. The `expo-audio` config plugin writes the manifest half from `enableBackgroundPlayback`, which is on; the Console half is a submission task nobody can do from the repo.
- **The microphone is deliberately not requested.** `expo-audio`'s plugin adds `RECORD_AUDIO` and an iOS microphone string by default, and `app.json` turns both off (`recordAudioAndroid: false`). Nothing in the app records: voice search is 6.10 and v2, and its own rule is that the mic is asked for the first time someone taps a voice feature. A permission declared and never used is exactly the Data-safety mismatch this section warns about, and it is free to avoid until there is something to ask for.
- **Target API level.** New apps must target API 36 (Android 16) from 31 August 2026.
- **The Data safety form must match runtime behaviour.** Google scans binaries and rejects on disagreement, and location is the most commonly mismatched category. Our declaration is unusually simple and worth keeping that way: no third-party analytics (section 9), and location never leaves the device except the one manual-city geocode — which must still be declared.
- **App bundle size.** Play caps the base download at 200 MB. The 120 MB base-install target (4.2) fits, but that headroom is exactly why tafsirs and audio are downloadable packs (4.3) rather than bundled; moving any of them into the binary would break submission.

### 11.4 Both stores

- **A working support URL and a privacy policy URL.** A broken support URL is among the most common rejections and the cheapest to avoid. Both must be live before the first submission.
- **Store privacy disclosures must agree with the privacy manifest and with what the app actually does.** Apple triangulates all three and rejects on any disagreement; Google scans for the same thing.
- **Content rating questionnaires** on both stores, answered consistently.
- **Reviewer notes.** Both reviews go faster with a short note explaining that the app is offline-first and needs no account, why location is requested (on-device prayer calculation, a single foreground fix), and why notifications are requested (prayer times the user opts into).
- **Attribution.** QUL resources and the bundled fonts carry attribution terms. The credits screen (4.1) satisfies them, and the `attributions` table in `quran.db` already carries the data.

### 11.5 Release gate

Run before every submission, alongside the airplane-mode gate in section 9:

1. Cold launch on a wiped device in airplane mode, from install through to counting dhikr and reading a surah.
2. iPad and a small phone (iPhone SE class) — nothing clipped, nothing unreachable.
3. If `UIBackgroundModes: audio` is declared: background the app and confirm audio keeps playing.
4. Every permission prompt appears in context, after an explainer, and never on first launch.
5. Privacy manifest, App Privacy answers and Data safety form re-checked against the current dependency list.
6. `npm run data:verify` passes, and the bundled database is the one intended to ship.

### 11.6 Sources

- Apple: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Offering account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/) · [Expo privacy manifests](https://docs.expo.dev/guides/apple-privacy/)
- Google: [Testing requirements for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465) · [Foreground service and full-screen intent requirements](https://support.google.com/googleplay/android-developer/answer/13392821) · [Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469) · [Prominent disclosure and consent](https://support.google.com/googleplay/android-developer/answer/11150561) · [Android 14 foreground service types](https://developer.android.com/about/versions/14/changes/fgs-types-required)
