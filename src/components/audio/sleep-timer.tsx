import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { SLEEP_MINUTES, usePlayback, type SleepTimerKind } from '@/audio/player';
import { Chip } from '@/components/audio/chip';
import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';

/**
 * The sleep timer (spec §6.9) — "essential for people who sleep to recitation".
 *
 * Three decisions, and the first two are the reason this is its own file rather
 * than another chip in `src/app/player.tsx`:
 *
 * - **The countdown ticks inside the chip.** An armed clock has to be visible or
 *   it is not trustworthy — "30 min" that never moves could be an armed timer or
 *   a stale label. So the chip re-renders once a second. Putting that second in
 *   the player screen's state would re-render the hero, the scrubber and the
 *   transport with it, which is the same mistake `usePlayheadMs` exists to
 *   avoid, one order of magnitude slower.
 * - **The interval runs only while a clock is armed**, and not at all for the
 *   content boundaries, which have nothing to count. `end of surah` is not
 *   "about four minutes": the engine knows where the surah ends and the user
 *   does not need a number they would then watch.
 * - **Choosing a timer closes the sheet; the armed one is a row you press to
 *   cancel.** There is no separate "off" button, because an armed timer is the
 *   only thing anyone opens this sheet twice for.
 *
 * The engine owns what the timer *does* — `src/audio/player.tsx` checks the
 * boundary kinds in its advance paths, before repeat, and pauses rather than
 * stops so the place is kept.
 */
export function SleepTimerChip({ onPress }: { onPress: () => void }) {
  const playback = usePlayback();
  const timer = playback?.sleep ?? { kind: 'off' as const };

  // A clock gets its own component, so the second-by-second subscription exists
  // only while there is something to count — and so that nothing above it in
  // the tree re-renders when it ticks.
  if (timer.kind === 'minutes' && timer.endsAt !== undefined) {
    return <CountdownChip endsAt={timer.endsAt} onPress={onPress} />;
  }

  return (
    <Chip
      label="Sleep timer"
      text={timer.kind === 'surah' ? 'End of surah' : timer.kind === 'playlist' ? 'End of queue' : 'Sleep'}
      active={timer.kind !== 'off'}
      onPress={onPress}
    />
  );
}

function CountdownChip({ endsAt, onPress }: { endsAt: number; onPress: () => void }) {
  const now = useNowMs();
  return (
    <Chip
      label="Sleep timer"
      text={`Sleep ${countdown(Math.max(0, endsAt - now))}`}
      active
      onPress={onPress}
    />
  );
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------
//
// An external store rather than a `setInterval` writing state, which is the
// same shape `usePlayheadMs` uses and for the same reason: the value is owned
// by something outside React, and reading `Date.now()` during a render is not
// idempotent. One interval serves every subscriber, and it does not exist while
// nobody is subscribed — which, by the split above, means while no clock is
// armed.

let nowMs = Date.now();
const clockListeners = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | null = null;

function subscribeClock(listener: () => void): () => void {
  clockListeners.add(listener);
  // The stored value is as old as the last subscription; a chip arming now must
  // not render a reading from an hour ago. React re-reads the snapshot after
  // subscribing, so writing it here is enough.
  nowMs = Date.now();
  ticker ??= setInterval(() => {
    nowMs = Date.now();
    clockListeners.forEach((notify) => notify());
  }, 1000);

  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }
  };
}

function readClock(): number {
  return nowMs;
}

function useNowMs(): number {
  return useSyncExternalStore(subscribeClock, readClock, readClock);
}

/** `m:ss` while it matters, `Nm` while it does not. */
function countdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds >= 600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The option list. `null` means the sheet is closed. */
export function SleepTimerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const colors = useColors();
  const playback = usePlayback();

  if (!open || !playback) return null;

  const timer = playback.sleep;
  const choose = (kind: SleepTimerKind, minutes?: number) => {
    playback.setSleepTimer(kind, minutes);
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable
        style={[styles.scrim, { backgroundColor: withAlpha(colors.neutral, 0.45) }]}
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
      />
      <View
        style={[styles.sheet, { backgroundColor: colors.base100, borderColor: colors.base300 }]}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.base300 }]} />
        </View>

        <View style={styles.header}>
          <Text variant="bodyStrong">Sleep timer</Text>
          <Text variant="caption" style={styles.muted}>
            Playback pauses rather than stopping, so you come back to where it ended.
          </Text>
        </View>

        <View style={styles.rows}>
          {SLEEP_MINUTES.map((minutes) => (
            <Option
              key={minutes}
              label={`${minutes} minutes`}
              hint="Pauses mid-ayah if it has to"
              chosen={timer.kind === 'minutes' && timer.minutes === minutes}
              onPress={() => choose('minutes', minutes)}
            />
          ))}
          <Option
            label="End of this surah"
            hint="Finishes the recitation first"
            chosen={timer.kind === 'surah'}
            onPress={() => choose('surah')}
          />
          <Option
            label="End of the queue"
            hint="Plays everything queued, then stops"
            chosen={timer.kind === 'playlist'}
            onPress={() => choose('playlist')}
          />
        </View>
      </View>
    </Modal>
  );
}

/**
 * A chosen row reads as a toggle rather than a selection: pressing it again is
 * how the timer is cancelled, and that is the second thing anyone wants here.
 */
function Option({
  label,
  hint,
  chosen,
  onPress,
}: {
  label: string;
  hint: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const playback = usePlayback();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: chosen }}
      accessibilityLabel={chosen ? `Cancel the timer: ${label}` : `Sleep after ${label}`}
      onPress={chosen ? () => playback?.setSleepTimer('off') : onPress}
      style={({ pressed }) => [
        styles.row,
        {
          borderColor: chosen ? colors.primary : colors.base300,
          backgroundColor: chosen ? withAlpha(colors.primary, 0.08) : 'transparent',
        },
        pressed && { opacity: 0.6 },
      ]}>
      <Text variant="bodyStrong">{chosen ? `✓  ${label}` : label}</Text>
      <Text variant="caption" style={styles.muted}>
        {chosen ? 'Press again to cancel' : hint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '80%',
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.xxxl,
  },
  handleRow: { alignItems: 'center', paddingTop: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: radii.pill },
  header: { padding: spacing.lg, gap: 2 },
  rows: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 2,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  muted: { opacity: 0.65 },
});
