# Tasbihfy Mobile

Native Quran, tasbih, and prayer app — fully offline, no ads, no account required.

A standalone Expo project with no code dependency on tasbihfy.com, which stays a separate product on
the web. See [`MOBILE_APP_SPEC.md`](./MOBILE_APP_SPEC.md) for the full product and technical spec,
and [`AGENTS.md`](./AGENTS.md) for the working conventions.

## Getting started

This is a **dev build**, not Expo Go — config plugins are needed for audio, notifications, MMKV, and
later widgets.

```sh
npm install
npm run prebuild        # expo prebuild --clean, regenerates /ios and /android
npm run ios             # or: npm run android
```

`npm start` alone works for JS-only changes once a dev build is installed on the device.

## Checks

```sh
npm run typecheck
npm run lint
npx expo export --platform android   # catches resolution and bundling breaks
```

## Where things live

| Path                       | What                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| `src/app/`                 | expo-router routes. Navigation is **unconfirmed** — see `NAVIGATION.md` |
| `src/theme/`               | Design tokens, palette, typography. The only place raw hex is allowed  |
| `src/components/geometry/` | The rub el hizb lattice, star-8 badge, and ornaments, drawn with Skia  |
| `src/components/ui/`       | Primitives (`Text`, `Panel`)                                           |
| `src/storage/`             | MMKV prefs; the SQLite DBs land here next                              |
| `assets/fonts/`            | Bricolage Grotesque and Amiri, both OFL                                |

## Status

**M1 — Foundation**, partially done: design system, typography, and the geometric identity are in
place and rendered on the reference screen at `/`. Still to come in M1: the QUL data pipeline and the
bundled SQLite Quran text for all four scripts.

## Licences

Bundled fonts are OFL; their licences ship alongside them in `assets/fonts/`. Quran datasets come
from [QUL](https://qul.tarteel.ai) and each carries its own attribution terms, to be shown on the
in-app credits screen (spec §4.1).
