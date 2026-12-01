import { useMemo } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';

import { usePlayback } from '@/audio/player';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { getChapter } from '@/quran/queries';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/**
 * The queue sheet (spec §6.9) — "upcoming surahs, reorder, add/remove" — opened
 * from the full player screen, which owns whether it is up.
 *
 * The decisions:
 *
 * - **A row is a surah, because the queue is.** The engine queues surahs in both
 *   modes and never lets an ayah queue span one (`src/audio/player.tsx`), which
 *   is the only reason a queue sheet can be written at all: surah mode plays one
 *   file per entry and ayah mode plays one entry's ayahs, and both answer "what
 *   is next" with the same list. So this file does no bookkeeping of its own —
 *   it renders `queueSurahs` and calls back into the engine.
 * - **An empty queue is a real state with two different meanings, and both get a
 *   sentence.** The engine empties `queueSurahs` for an arbitrary ayah selection
 *   — the reader playing a range, a playlist of part-surahs — because a
 *   row-per-surah there would claim to reorder ayahs it is not holding. That is
 *   not an error and not nothing; §9 asks for calm and specific, so the sheet
 *   says which selection it is looking at rather than showing a blank list.
 * - **Arrows, not a drag**, following the playlist editor's settled call
 *   (`src/app/(tabs)/listen/[collection].tsx`): `moveInQueue` wants two indices,
 *   two buttons say exactly that, and nothing here needs a gesture library or
 *   measured rows. They are absent at the ends rather than disabled — a control
 *   that never works is worse than no control — and the row keeps its height
 *   because the slots are fixed-width.
 * - **The whole queue is shown, with what has played dimmed.** A listener's "go
 *   back to Al-Mulk" is as ordinary as "what is next", and the engine already
 *   supports it: `playQueueAt` jumps anywhere, forwards or back. Hiding played
 *   entries would also make the sheet jump under the finger each time a surah
 *   ended. Dimming says which way time has gone without removing the target.
 * - **The playing row is marked by its ground**, the tinted-background rule
 *   `ayah-card.tsx` sets for the recited ayah. A border here would read as a
 *   fifth edge in a list that is already all rounded rectangles.
 *
 * The row's label is the tap target and the controls are its siblings rather
 * than children: a pressable inside a pressable makes "which one did I hit" a
 * platform question, and this sheet removes things.
 *
 * It deliberately does not *add* to the queue. `addToQueue` exists, but choosing
 * a surah needs the 114-row list, which is the Listen tab — a second copy of it
 * inside a sheet over the player is the wrong place to browse the corpus. "Add"
 * in §6.9's sense is the Listen row's long-press; this is where it lands.
 */

export interface QueueSheetProps {
  open: boolean;
  onClose: () => void;
}

export function QueueSheet({ open, onClose }: QueueSheetProps) {
  const colors = useColors();
  const playback = usePlayback();
  const quranDb = useQuranDb();

  const queueSurahs = playback?.queueSurahs;

  // One read per queue entry, once per queue — not one per row per render. A
  // chapter row is a primary-key lookup and synchronous, like everything else
  // drawn from the corpus (§9 wants local content on screen with no skeleton).
  // The fallback is inside the callback so an absent provider does not hand the
  // dependency list a fresh empty array on every render.
  const entries = useMemo(
    () =>
      (queueSurahs ?? []).map((surah) => {
        // Null only for a surah outside 1–114, which a queue cannot hold — the
        // row degrades to its number rather than the sheet refusing to draw.
        const chapter = getChapter(quranDb, surah);
        return {
          surah,
          name: chapter?.nameSimple ?? `Surah ${surah}`,
          ayahs: chapter?.versesCount ?? 0,
        };
      }),
    // `queueSurahs` is a fresh array only when the queue changes — the engine
    // publishes it from a single piece of state.
    [quranDb, queueSurahs]
  );

  if (!open) return null;

  const playingSomething = playback?.current != null;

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
          <Text variant="bodyStrong">Queue</Text>
          <Text variant="caption" style={styles.muted}>
            {describeQueue(entries.length, playback?.queueIndex ?? 0, playingSomething)}
          </Text>
        </View>

        {entries.length === 0 ? (
          <View style={styles.empty}>
            <Text variant="body">
              {playingSomething
                ? 'What is playing is a selection of ayahs, not a list of surahs, so there is no queue to reorder.'
                : 'Nothing is playing yet.'}
            </Text>
            <Text variant="caption" style={styles.muted}>
              {playingSomething
                ? 'Play a surah or a collection from Listen and its surahs will appear here.'
                : 'Start a surah or a collection from Listen and its queue will appear here.'}
            </Text>
          </View>
        ) : (
          <FlatList
            data={entries}
            keyExtractor={(entry, index) => `${entry.surah}-${index}`}
            contentContainerStyle={styles.rows}
            renderItem={({ item, index }) => (
              <QueueRow
                name={item.name}
                ayahs={item.ayahs}
                position={index + 1}
                current={index === (playback?.queueIndex ?? 0)}
                played={index < (playback?.queueIndex ?? 0)}
                playing={index === (playback?.queueIndex ?? 0) && (playback?.playing ?? false)}
                first={index === 0}
                last={index === entries.length - 1}
                onPlay={() => {
                  playback?.playQueueAt(index);
                  onClose();
                }}
                onUp={() => playback?.moveInQueue(index, index - 1)}
                onDown={() => playback?.moveInQueue(index, index + 1)}
                onRemove={() => playback?.removeFromQueue(index)}
              />
            )}
          />
        )}
      </View>
    </Modal>
  );
}

/** What the queue is, in one line, reduced to what there is to say. */
function describeQueue(count: number, at: number, playing: boolean): string {
  if (count === 0) return playing ? 'Not a surah queue' : 'Empty';
  const where = `${Math.min(at + 1, count)} of ${count}`;
  return count === 1 ? '1 surah' : `${where} surahs`;
}

/**
 * One queue entry.
 *
 * The label is a button and the three controls are not inside it, so removing a
 * surah can never be read as jumping to it.
 */
function QueueRow({
  name,
  ayahs,
  position,
  current,
  played,
  playing,
  first,
  last,
  onPlay,
  onUp,
  onDown,
  onRemove,
}: {
  name: string;
  ayahs: number;
  position: number;
  current: boolean;
  played: boolean;
  playing: boolean;
  first: boolean;
  last: boolean;
  onPlay: () => void;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}) {
  const colors = useColors();

  return (
    <View
      style={[
        styles.row,
        {
          borderColor: colors.base300,
          // Ground, not a border — `ayah-card.tsx`'s rule for the ayah being
          // recited, for the same reason: the list is already all edges.
          backgroundColor: current ? withAlpha(colors.primary, 0.1) : colors.base200,
        },
        played && styles.played,
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          current
            ? `${name}, ${playing ? 'playing now' : 'paused here'}. Play it from the beginning.`
            : `Play ${name}, entry ${position} in the queue.`
        }
        onPress={onPlay}
        style={({ pressed }) => [styles.rowCopy, pressed && { opacity: 0.6 }]}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {current ? `${playing ? '▶' : '❙❙'}  ${name}` : name}
        </Text>
        <Text variant="caption" style={styles.muted}>
          {ayahs > 0 ? `${position}  ·  ${ayahs} ayahs` : `${position}`}
        </Text>
      </Pressable>

      <View style={styles.controls}>
        <View style={styles.slot}>
          {first ? null : <Glyph glyph="▲" label={`Move ${name} up the queue.`} onPress={onUp} />}
        </View>
        <View style={styles.slot}>
          {last ? null : (
            <Glyph glyph="▼" label={`Move ${name} down the queue.`} onPress={onDown} />
          )}
        </View>
        <Glyph
          glyph="✕"
          label={`Remove ${name} from the queue.`}
          tint={withAlpha(colors.error, 0.9)}
          onPress={onRemove}
        />
      </View>
    </View>
  );
}

function Glyph({
  glyph,
  label,
  tint,
  onPress,
}: {
  glyph: string;
  label: string;
  tint?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.glyph, pressed && { opacity: 0.6 }]}>
      <Text
        allowFontScaling={false}
        style={[styles.glyphText, { color: tint ?? withAlpha(colors.baseContent, 0.7) }]}>
        {glyph}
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
  empty: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.xs },
  rows: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET + spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  played: { opacity: 0.55 },
  rowCopy: { flex: 1, gap: 2, justifyContent: 'center', minHeight: MIN_TOUCH_TARGET },
  controls: { flexDirection: 'row', alignItems: 'center' },
  slot: { width: MIN_TOUCH_TARGET, alignItems: 'center' },
  glyph: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphText: { fontFamily: fontFamily.medium, fontSize: 15 },
  muted: { opacity: 0.7 },
});
