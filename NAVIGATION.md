# Navigation — UNCONFIRMED

The app's navigation structure is **not settled**. Nothing in the codebase should
assume a final shape until this file says otherwise.

## Current state

`src/app/_layout.tsx` is a plain `<Stack>` with a single route (`index`, the
design-foundation reference screen). No tab bar exists yet, deliberately.

## What the spec proposes (§6.1) — a proposal, not a decision

- Bottom tabs: **Home · Quran · Counter · Prayer · More**, counter centre and
  largest, tabs fixed with no scroll-away behaviour.
- A persistent **mini-player bar** just above the tab bar whenever Quran audio is
  active, surviving navigation everywhere except inside the reader for the surah
  currently playing.

## Open questions

- Five tabs vs. fewer, with Duas/Adhkar/99 Names living under More or promoted.
- Whether Listen (§6.9) is a tab of its own or stays inside the Quran tab.
- Whether the counter earns the centre slot, or Home does.
- Native tabs (`expo-router/unstable-native-tabs`) vs. the JS `<Tabs>`
  navigator — the mini-player bar is easier to compose above the JS one.

## When it is decided

1. Replace the `<Stack>` in `src/app/_layout.tsx` and move screens under a
   `src/app/(tabs)/` group.
2. Delete this file's "UNCONFIRMED" heading and record the decision instead.
3. Drop the corresponding note from `AGENTS.md`.
