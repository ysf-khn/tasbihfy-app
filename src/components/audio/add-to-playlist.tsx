import { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { usePlayback } from '@/audio/player';
import { Text } from '@/components/ui/text';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { addRange, createCollection, type Collection } from '@/user/collections';
import { useUserDb } from '@/user/db';
import { useCollections } from '@/user/hooks';

/**
 * What a long-press on a surah in Listen offers (spec §6.9).
 *
 * The decisions behind it:
 *
 * - **"Add to queue" is here, not in the queue sheet.** §6.9 asks the queue
 *   sheet for "upcoming surahs, reorder, add/remove", but *picking* a surah to
 *   add means the 114-row track list — which is the screen this sheet is
 *   already open over. So the queue sheet removes and reorders, and adding is a
 *   long-press where the surah is. It appends without interrupting what is
 *   playing, which is what makes it worth having rather than a second play
 *   button.
 *
 * - **Only the user's own playlists are targets.** The shipped collections —
 *   Al-Kahf, Juz 'Amma, the Friday and night sets — carry a `presetKey` and are
 *   a fixed set: they are the app's editorial answer to "what should I play",
 *   and a surah appended to one by accident would silently stop being that. So
 *   this sheet filters on `presetKey === null`, and a user who wants a preset
 *   plus a surah makes their own playlist.
 * - **"New playlist" is the first row, not a last resort.** With no playlists
 *   yet, the gesture has to do something, and a dialog asking for a name before
 *   anything happens is one more step between a long-press and a result. The
 *   playlist gets a positional default name and the surah lands in it in the
 *   same tap; renaming it lives on the playlist itself.
 * - **An already-added playlist is shown, not hidden.** Removing the row would
 *   answer "where did it go" with nothing. It stays, reads ✓, and does not
 *   respond to a press, so the sheet can never produce a duplicate range.
 * - **Adding is one `addRange`, not a transaction.** One row, by primary key,
 *   synchronous like the rest of `src/user/` (§4.4) — and reactive, so the
 *   playlist screen behind the sheet is already right when it closes.
 *
 * It deliberately adds **whole surahs only**. An arbitrary ayah range is a real
 * `collection_items` row, but choosing one needs two verse pickers and a
 * preview, which is the reader's long-press sheet and the playlist editor, not
 * a sheet thrown up over a surah list.
 */

export interface AddToPlaylistSheetProps {
  /** The surah to add. `null` means the sheet is closed. */
  surah: number | null;
  surahName: string;
  /** The surah's `verses_count` — the last ayah of the range. */
  ayahCount: number;
  onClose: () => void;
}

export function AddToPlaylistSheet({
  surah,
  surahName,
  ayahCount,
  onClose,
}: AddToPlaylistSheetProps) {
  const colors = useColors();
  const db = useUserDb();
  const collections = useCollections();
  const playback = usePlayback();

  const playlists = useMemo(
    () => collections.filter((collection) => collection.presetKey === null),
    [collections]
  );

  if (surah === null) return null;

  const range = {
    firstSurah: surah,
    firstAyah: 1,
    lastSurah: surah,
    lastAyah: ayahCount,
  };

  const contains = (collection: Collection) =>
    collection.items.some(
      (item) =>
        item.firstSurah === surah &&
        item.firstAyah === 1 &&
        item.lastSurah === surah &&
        item.lastAyah === ayahCount
    );

  const addTo = (collectionId: string) => {
    addRange(db, collectionId, range);
    onClose();
  };

  const addToNew = () => {
    const id = createCollection(db, `Playlist ${playlists.length + 1}`);
    addRange(db, id, range);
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
          <Text variant="bodyStrong">{surahName}</Text>
          <Text variant="caption" style={styles.muted}>
            The whole surah — all {ayahCount} ayahs
          </Text>
        </View>

        <ScrollView contentContainerStyle={styles.rows}>
          {playback?.current ? (
            <Row
              label="＋  Add to the queue"
              hint="Plays after what is queued now"
              accessibilityLabel={`Add ${surahName} to the end of the playback queue`}
              onPress={() => {
                playback.addToQueue(surah);
                onClose();
              }}
            />
          ) : null}

          <Row
            label="＋  New playlist"
            hint={`Creates “Playlist ${playlists.length + 1}” with ${surahName} in it`}
            accessibilityLabel={`Create a new playlist containing ${surahName}`}
            onPress={addToNew}
          />

          {playlists.length === 0 ? (
            <Text variant="caption" style={[styles.muted, styles.empty]}>
              You have no playlists of your own yet. The built-in sets are fixed, so a surah you
              save goes into one you make.
            </Text>
          ) : (
            playlists.map((collection) => {
              const added = contains(collection);
              return (
                <Row
                  key={collection.id}
                  label={added ? `✓  ${collection.name}` : collection.name}
                  hint={
                    added
                      ? 'Already in this playlist'
                      : `${collection.items.length} ${
                          collection.items.length === 1 ? 'entry' : 'entries'
                        }`
                  }
                  accessibilityLabel={
                    added
                      ? `${surahName} is already in ${collection.name}`
                      : `Add ${surahName} to ${collection.name}`
                  }
                  disabled={added}
                  onPress={() => addTo(collection.id)}
                />
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Row({
  label,
  hint,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  label: string;
  hint: string;
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderColor: colors.base300 },
        disabled && styles.disabled,
        pressed && { opacity: 0.6 },
      ]}>
      <Text variant="bodyStrong">{label}</Text>
      <Text variant="caption" style={styles.muted}>
        {hint}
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
  disabled: { opacity: 0.5 },
  empty: { paddingHorizontal: spacing.xs, paddingTop: spacing.xs },
  muted: { opacity: 0.65 },
});
