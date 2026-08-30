# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing any code.

# Expo MCP

Remote server is configured in `.mcp.json` (`https://mcp.expo.dev/mcp`, OAuth) — gives docs, library
management, EAS builds, TestFlight, and store reviews.

Local capabilities (simulator screenshots, UI automation, DevTools, app logs, Expo Router sitemap)
require the dev server to be running with the tunnel enabled:

```sh
npx expo login   # once — the tunnel authenticates as your Expo account
npm run start:mcp
```

Plain `npm start` leaves the local tools unavailable.

# This project

`MOBILE_APP_SPEC.md` is the source of truth for product and design decisions. Read the relevant
section before building a feature; section numbers are cited throughout the code.

## Not Expo Go

Config plugins (widgets, notification sounds, audio, MMKV/Nitro) mean this runs on a **dev build**,
not Expo Go: `npm run prebuild`, then `npm run ios` / `npm run android`. `/ios` and `/android` are
generated and gitignored.

## Web is a non-goal

Spec §2. `react-native-web` and `react-dom` are deliberately not installed and there is no `web`
script. Don't add `.web.tsx` variants; the web app at tasbihfy.com stays a separate product.

## Navigation is UNCONFIRMED

See `NAVIGATION.md`. The root is a plain `<Stack>` on purpose — the tab structure in spec §6.1 is a
proposal, not a decision. Don't build a tab bar until that file says it's settled.

## Design system

Everything visual comes from `src/theme` (spec §5):

- `palette.ts` is the **only** file allowed to contain raw hex. Components reference semantic tokens
  via `useColors()` / `useTheme()`.
- `tokens.ts` — spacing, radii, lattice, ornament, motion. `typography.ts` — text variants, Arabic
  scripts, size steps, line-height rules.
- No gradients anywhere. The lattice fade masks in `src/components/geometry/lattice.tsx` are the
  single exception, and they fade opacity, not colour.
- The geometric identity is **drawn with Skia**, never shipped as raster assets:
  `src/components/geometry/` holds the rub el hizb lattice, the star-8 badge, and the ornaments.

## Data pipeline

`data/` builds `assets/db/quran.db` from QUL exports. `data/README.md` has the download
checklist and the output schema; `data/manifest.ts` is the record of which QUL resource each
file is.

```sh
npm run data:fixtures   # synthetic QUL-shaped sources in .tmp — smoke-test without downloads
npm run data:inspect    # what landed in data/sources, what is missing
npm run data:build      # -> assets/db/quran.db
npm run data:verify     # ALWAYS after a build — structure, font coverage, search round-trip
```

Pipeline code is Node ESM with native TS type-stripping (`data/package.json` scopes
`type: module`, `data/tsconfig.json` typechecks it separately). It uses `node:sqlite`, so there
is no native build step.

Two rules that matter:

- **Never transform ayah text** (spec §1 rule 5). Text is copied verbatim; only the FTS index
  stores a folded copy.
- **Search folding is shared**, not duplicated: `src/quran/fold.ts` is imported by both the
  build-time indexer and any runtime query. An unfolded query against the folded index silently
  returns nothing.

## Fonts

Registered at runtime through `useFonts` in `src/app/_layout.tsx` (not the expo-font config plugin,
which derives iOS family names from the font file rather than the key you pass).

Four families ship: Bricolage Grotesque (UI) and Amiri, both OFL; KFGQPC Hafs and AlQuran IndoPak,
both from QUL.

Which face renders which script was decided by **measuring glyph coverage against the actual text**
in `quran.db`, not by the font names. `npm run data:verify` enforces it:

| Script                  | Font              | Why                                                    |
| ----------------------- | ----------------- | ------------------------------------------------------ |
| uthmani, uthmani_simple | KFGQPC Hafs       | Full coverage                                          |
| imlaei                  | Amiri             | KFGQPC Hafs does not map U+0622 (آ), used 1,511 times   |
| indopak                 | IndoPak Nastaleeq | The only face mapping the PUA waqf signs (U+E000–E0FF) |

The IndoPak face is QUL font/242, the **Hanafi waqf-lazmi Nastaleeq** variant, so `hasIndopakFont`
is `true`. Its metrics confirm the Nastaleeq style and justify `LINE_HEIGHT_NASTALEEQ`: 2.11 em
natural line height against 1.76 em for both naskh faces, and a GPOS table 4× its GSUB — cursive
positioning rather than ligature stacking. Its internal family name is "AlQuran IndoPak by
QuranWBW", which is why the file is named for what it is rather than what it calls itself.

KFGQPC Hafs is free to use, copy and distribute but must not be modified or sold; its EULA belongs
on the credits screen.

## Placeholder assets

`assets/images/icon.png`, `assets/expo.icon/`, and `assets/images/splash-icon.png` are still the
Expo template's artwork. Spec §5.3 wants the app icon, splash, and notification icon all built from
the star-8 mark on evergreen. Replace before any build leaves the machine.

## Checks

```sh
npm run typecheck   # tsc --noEmit
npm run lint
npx expo export --platform android   # catches resolution/bundling breaks
```
