# Navigation — DECIDED

Settled 2026-08-31. This file is now the record of the decision, not a list of
open questions. Spec §6.1 says the same thing in product terms.

## The structure

**Five bottom tabs, native tab bar:**

```
┌────────────────────────────────────────────┐
│  ▶ Al-Mulk · Alafasy          ⏸  ✕        │  mini-player
├────────────────────────────────────────────┤
│   ⌂       ☾       ▶       🕌      ✦       │
│ Home    Quran   Listen  Prayer  Dhikr     │
└────────────────────────────────────────────┘
```

| Tab        | Holds                                                                                      | Spec        |
| ---------- | ------------------------------------------------------------------------------------------ | ----------- |
| **Home**   | Today strip, next-prayer countdown, prayer check row, time-aware adhkar suggestion, hadith of the day, nightly checklist, quick links. Also the way in to Progress and, behind a gear, Settings. | §6.2, §6.7, §6.8 |
| **Quran**  | Surah index, reader in both views — translation and mushaf page — search, bookmarks, jump drawer. | §6.4, §6.11 |
| **Listen** | Reciter picker, surah track lists, built-in and custom playlists, the full player.           | §6.9        |
| **Prayer** | Today's times, countdown, monthly timetable, qibla compass, tap-to-log.                       | §6.5        |
| **Dhikr**  | Counter, adhkar sessions, Hisnul Muslim duas, 99 Names.                                      | §6.3, §6.6  |

## Why this shape

- **The counter does not get the centre slot, and there is no centre button.**
  That layout came from the web app, where the product *was* a tasbih. A large
  centre action belongs to apps with one dominant repeated action; an all-in-one
  has none, and tabs are destinations rather than actions.
- **There is no More tab.** What it would have held splits cleanly: Settings,
  backup, downloads and credits are configuration and sit behind a gear on Home;
  Progress is engagement and belongs on Home, which is already the dashboard,
  with a "see all". Nothing is left over, and a More tab is where features go to
  die.
- **Dhikr is one tab, not four.** Counter, adhkar, duas and 99 Names are the same
  mental category. The web splits them because a web nav bar has room for eight
  links; nobody thinks of "Hisnul Muslim" and "morning adhkar" as different
  places.
- **Listen is its own tab**, promoted out of Quran. The deliberate cost is that
  "I want Quran" now resolves to two tabs. That is accepted because listening is
  a distinct daily habit — often with the screen off — rather than a mode of
  reading. The cost is contained by the first consequence below.

## Consequences this decision creates

These are obligations, not notes. Each one is a thing that breaks if ignored.

1. **One playback engine, two entry points.** §6.9's shared-engine rule stops
   being an implementation preference and becomes load-bearing: playback state
   lives in an app-level provider above the tabs, never in either tab. Pressing
   play in the reader must **not** navigate to Listen — it populates the
   mini-player and leaves the reader alone; opening Listen afterwards shows that
   same session already in progress. Two tabs must never own two players.

   **Built in M3** as `src/audio/player.tsx`. Two details of it are worth
   knowing before Listen is written on top: the playhead is deliberately *not*
   React state (word-level highlight needs it ten times a second, and state
   would re-render every ayah card at that rate — it goes through a tiny
   external store instead), and the reader's transport bar composes into the
   Quran tab's own stack rather than floating, which is exactly the shape
   consequence 2 will have to generalise.

2. **The mini-player has two mounts, and the tab bar's height is never one of
   the inputs.** ~~This was the main engineering risk.~~ **Settled 2026-12-01**,
   at the start of M4. `src/components/audio/mini-player.tsx` carries the
   argument; this is the shape.

   `NativeTabs.BottomAccessory` is exactly Apple's
   `UITabBarController.bottomAccessory` — the Apple Music slot — but it is
   **iOS 26+ only**: `react-native-screens` implements it in `TabsHost.ios` and
   nowhere else. The obvious fallback for Android and older iOS, a bar in the
   root layout floating above the tab bar, is impossible, because **the tab
   bar's height cannot be measured** — a documented limitation, since the bar is
   not always at the bottom (iPad, Vision Pro) and there is no layout callback
   yet. A floating bar cannot find the edge it floats on.

   The answer is to stop treating the mini-player as something that sits above
   the tab bar and treat it as **the last row of a tab screen's own content
   box**, which is a box that already ends where the bar begins:

   - **Android** — `expo-router` wraps each tab's content in screens'
     `SafeAreaView` with `edges={{ bottom: true }}`, and Material's
     `BottomNavigationView` takes its height out of the content area rather than
     overlaying it. In-flow at the bottom *is* above the tab bar. Nothing is
     measured.
   - **iOS 18–25** — content runs behind the translucent bar, so in-flow alone
     would put the player under glass. But UIKit gives a tab bar controller's
     child the bar inside its *safe-area* inset, and `expo-router` mounts a
     `SafeAreaProvider` per tab screen, so `insets.bottom` is the number needed.
     The limitation is dodged, not fought.
   - **iOS 26+** — the OS owns the slot, so use it. `MINI_PLAYER_IS_NATIVE` is
     true, the in-flow mount renders nothing, and `(tabs)/_layout.tsx` passes
     the same component to `NativeTabs.BottomAccessory`. Hand-rolling it there
     would mean reimplementing liquid glass and losing `minimizeBehavior`.

   Two consequences worth keeping:

   - **The in-flow mount is `ScreenRoot`, not five tabs.** Every tab screen
     already goes through one component (consequence 5), so the mini-player cost
     one `<MiniPlayerSlot />` and an opt-out prop for the screen that will *be*
     the player.
   - **`BottomAccessory` renders two copies** of its content — `regular` and
     `inline`, via `NativeTabs.BottomAccessory.usePlacement()` — and state is not
     shared between them. `MiniPlayer` therefore keeps none: the coarse state
     comes from the engine above the tabs, the playhead is a separate external
     store it does not read, and the surah name is a synchronous corpus read.
     M3 had already put playback above the tabs for an unrelated reason, so this
     constraint cost nothing.

3. **Tab icons ship as raster assets, and §5.3 now says so.** A native tab bar
   takes SF Symbols, Material symbols, or images — it cannot host a Skia canvas.
   Where a tab uses the star-8 mark, it is exported from the same geometry by the
   icon script rather than drawn at runtime, exactly as the app icon already is.
   In-app the mark stays Skia; only OS-owned chrome gets a raster.

   As built: Home, Quran and Listen take system glyphs on both platforms, and
   Prayer takes Material's `mosque` on Android. Only two rasters exist —
   `prayer` (iOS, which has no mosque symbol) and `dhikr` (both, since neither
   set has a tasbih and the rub el hizb is the better answer anyway) — generated
   by `scripts/generate-tab-icons.mjs` from `src/components/geometry/star8.ts`,
   the same numbers the Skia badge draws from. They are black on transparency,
   because both platforms tint by alpha.

   One thing to check on a device: Expo's docs state that Android renders image
   icons in their original colours, which would leave the Dhikr icon black in
   dark mode. Reading `react-native-screens` suggests otherwise — it sets
   `itemIconTintList` on the `BottomNavigationView`, which tints a bitmap
   drawable like any other. If the docs turn out to be right, the fallback is a
   `VectorDrawable` shipped through a config plugin and referenced with the
   `drawable` prop.

4. **The tabs API is alpha.** `expo-router/unstable-native-tabs` is documented as
   "subject to change". Pin the expo-router version, and treat the tab layout as
   something to re-verify on every SDK upgrade rather than assume forward
   compatibility.

5. **Re-tapping the active tab pops its stack to the root.** That is the correct
   native behaviour and should stay, which makes §6.4's per-surah reading-position
   memory a hard requirement rather than a nicety — a reader who taps Quran twice
   must land back where they were, not at the top of the surah.

   It also constrains every screen's markup: the same gesture scrolls the
   content to the top, and both that and iOS's automatic content insets only
   work if the screen's `ScrollView` can be found as its first scrollable. That
   is why `src/components/ui/screen.tsx` exists and why its wrapper is marked
   `collapsable={false}` — React Native would otherwise flatten it away.

6. **Five tabs is the ceiling, not a starting point.** Android's tab bar caps at
   five items, and this is five. A sixth destination cannot become a tab later;
   it has to fit inside one of these. §6.1 argues nothing needs to, but the
   decision is now load-bearing rather than a preference.

7. **Every tab mounts at launch.** Native tabs render all screens eagerly and
   this cannot be turned off — the native bar needs each one available for its
   transitions. Anything expensive at mount is therefore paid five times on a
   cold start, whether or not the user opens that tab. The corpus reads in
   `src/quran/queries.ts` are synchronous by design (§9), so the Quran tab's
   surah index must stay a cheap read, and the reader's per-ayah work must hang
   off navigation rather than off mount. Where a tab genuinely cannot be cheap,
   `useIsFocused` or a first-focus flag defers it.

## Still open

- ~~The mini-player fallback for Android and iOS < 26.~~ Settled 2026-12-01 —
  see consequence 2. Not yet run on hardware — the first thing to check is
  listed under "Not yet verified on a device" below.
- ~~The icon set.~~ Settled while building the shell — see consequence 3.

Nothing on this list. The open items that remain are device-verification, below.

## How it is built

The shell exists as of 2026-08-31. Quran holds the reader; the other four hold a
placeholder naming the milestone that fills them. The structure is final.

```
src/app/
  _layout.tsx              theme, fonts, corpus DB, root stack
  (tabs)/
    _layout.tsx            NativeTabs — five triggers, in bar order
    (home)/                a group, so its index answers "/"
    quran/                 index (surah list), [surah] (reader, both views),
                           search, bookmarks, downloads,
                           display / jump / tafsir / share (modals)
    listen/  prayer/  dhikr/
                           each: _layout.tsx -> TabStack, index.tsx
  design-check.tsx         reference screens, pushed over the tab bar
  quran-check.tsx
```

Four things about that layout are decisions rather than mechanics:

- **Home is a group, `(home)`.** Groups contribute no path segment, so
  `(tabs)/(home)/index.tsx` answers `/` — which the app needs, since that is the
  URL it opens with — while still being a directory that can hold a stack.
- **Every tab has its own stack**, four of them rendering the shared `TabStack`
  component and Quran declaring its own so the display sheet can be a modal. A screen pushed from a tab must stay inside that tab; pushing onto
  the root stack instead slides it over the tab bar and drops the user out of
  the shell. Progress and Settings push onto Home's stack for exactly this
  reason.
- **Tab order comes from the trigger order, not the file system.** Expo Router
  sorts a layout's screens by the order its children are declared, so the bar
  reads Home · Quran · Listen · Prayer · Dhikr rather than alphabetically. A
  route in `(tabs)/` with no trigger is not shown at all.
- **The reference screens sit outside the tab group** and are pushed onto the
  root stack, so they cover the tab bar. They are developer surfaces, not
  destinations, and Home links to them until it has real content.

The playback provider now mounts **above** the tabs, in the root `_layout.tsx`
alongside `QuranDbProvider` and `UserDbProvider`, with the §4.3 download manager
outside it (a job can be started from the player's own "download this surah").
M4's Listen surface plugs into that provider rather than replacing it.

## Not yet verified on a device

Nothing here has run on hardware. The parts most likely to need adjustment are
the ones the API is least explicit about:

- Safe-area handling in `screen.tsx` — Android wraps tab content for the bottom
  inset and iOS folds it into the scroll view's adjusted inset, so the screen
  claims only the top edge. If the top is padded twice, that assumption is
  wrong, not the component.
- Whether Android tints the two raster icons (consequence 3).
- **The mini-player's three geometries** (consequence 2). On Android: that the
  bar lands flush on top of the tab bar, with no gap and nothing clipped, and
  that the last row of a list stays reachable above it. On iOS 18–25: that
  `insets.bottom` inside a tab screen really is the tab bar, so the bar is not
  under the glass — and that the extra scroll space the automatic content inset
  then adds below a list is small enough to live with. On iOS 26+: that the
  accessory appears and disappears with the queue rather than reserving an empty
  slot, and that the `inline` placement is reached at all.
- Whether the label font override reads correctly at each platform's own tab
  label size — only the family is set, deliberately, so the size stays native.
