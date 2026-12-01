/**
 * Audio preferences (spec §6.4's settings drawer, §6.8's settings screen).
 *
 * The same split the reader already makes between `preferences.ts` and
 * `display.ts` holds here: these change how playback *behaves*, and none of
 * them is a record of anything. What was actually listened to is in the
 * activity ledger (§4.4), never in MMKV.
 */

import { useCallback } from 'react';
import { useMMKVBoolean, useMMKVNumber, useMMKVString } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

import { useReciter, type Reciter } from './reciters';

/**
 * Spec §6.4's three, plus §6.9's fourth.
 *
 * `playlist` is the queue rather than the surah — it only differs from `surah`
 * once there is more than one entry, which is exactly when §6.9's collections
 * make it meaningful. One cycle and one label serve both surfaces, below, so
 * the reader and the player can never disagree about what the chip means.
 */
export type RepeatMode = 'off' | 'verse' | 'surah' | 'playlist';

/** The order the chip cycles in, everywhere. */
const REPEAT_CYCLE: readonly RepeatMode[] = ['off', 'verse', 'surah', 'playlist'];

export function nextRepeat(mode: RepeatMode): RepeatMode {
  return REPEAT_CYCLE[(REPEAT_CYCLE.indexOf(mode) + 1) % REPEAT_CYCLE.length];
}

export function repeatLabel(mode: RepeatMode): string {
  if (mode === 'verse') return 'Ayah ↻';
  if (mode === 'surah') return 'Surah ↻';
  if (mode === 'playlist') return 'Queue ↻';
  return 'Repeat';
}

/** The speeds the player offers. 1× is where the control starts. */
export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const DEFAULT_SPEED_INDEX = 1;

export interface AudioSettings {
  /**
   * Null when the build carries no recitation data at all — the same shape as
   * a build with no mushaf layout (§6.11 stage 1). Callers hide their playback
   * controls rather than offering a player that cannot play; they never treat
   * it as an error, because it is a property of the binary, not of the user.
   */
  reciter: Reciter | null;
  setReciterKey: (key: string) => void;

  speed: number;
  speedIndex: number;
  setSpeedIndex: (index: number) => void;

  repeat: RepeatMode;
  setRepeat: (mode: RepeatMode) => void;

  /** Scroll the reader to the ayah being recited (§6.4). */
  autoScroll: boolean;
  setAutoScroll: (next: boolean) => void;

  /**
   * Highlight the word being recited. On by default — it is the reason the
   * segment timestamps are fetched at all, and it is what makes the reader a
   * reading surface rather than a player with text beside it.
   */
  wordHighlight: boolean;
  setWordHighlight: (next: boolean) => void;

  /** §6.9: the full player shows the text panel rather than the artwork. */
  textPanel: boolean;
  setTextPanel: (next: boolean) => void;
}

function clampIndex(stored: number | undefined): number {
  if (stored === undefined || !Number.isInteger(stored)) return DEFAULT_SPEED_INDEX;
  return Math.min(Math.max(stored, 0), PLAYBACK_SPEEDS.length - 1);
}

function isRepeatMode(value: string | undefined): value is RepeatMode {
  return REPEAT_CYCLE.includes(value as RepeatMode);
}

export function useAudioSettings(): AudioSettings {
  const [reciterKey, setReciterKey] = useMMKVString(KV_KEYS.audioReciter, kv);
  const [storedSpeed, setStoredSpeed] = useMMKVNumber(KV_KEYS.audioSpeed, kv);
  const [storedRepeat, setStoredRepeat] = useMMKVString(KV_KEYS.audioRepeat, kv);
  const [autoScroll, setAutoScroll] = useMMKVBoolean(KV_KEYS.audioAutoScroll, kv);
  const [wordHighlight, setWordHighlight] = useMMKVBoolean(KV_KEYS.audioWordHighlight, kv);
  const [textPanel, setTextPanel] = useMMKVBoolean(KV_KEYS.audioTextPanel, kv);

  const speedIndex = clampIndex(storedSpeed);
  // A stored key that names a reciter this build does not carry falls back to
  // the default rather than to nothing — someone who picked a reciter, then
  // took an update that dropped them, should still have audio.
  const reciter = useReciter(reciterKey);

  return {
    reciter,
    setReciterKey: useCallback((key: string) => setReciterKey(key), [setReciterKey]),

    speed: PLAYBACK_SPEEDS[speedIndex],
    speedIndex,
    setSpeedIndex: useCallback(
      (index: number) => setStoredSpeed(clampIndex(index)),
      [setStoredSpeed]
    ),

    repeat: isRepeatMode(storedRepeat) ? storedRepeat : 'off',
    setRepeat: useCallback((mode: RepeatMode) => setStoredRepeat(mode), [setStoredRepeat]),

    autoScroll: autoScroll ?? true,
    setAutoScroll,

    wordHighlight: wordHighlight ?? true,
    setWordHighlight,

    // Artwork first. The text panel is the deliberate flip, not the default:
    // §6.9 separates Listen from the reader precisely so that listening does
    // not start as reading.
    textPanel: textPanel ?? false,
    setTextPanel,
  };
}
