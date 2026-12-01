import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { usePlayback } from '@/audio/player';
import { collectionQueue, describeRange, wholeSurahOf } from '@/audio/playlists';
import { ScreenRoot } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';
import type { Collection, CollectionItem } from '@/user/collections';
import { deleteCollection, moveItem, removeItem, renameCollection } from '@/user/collections';
import { useUserDb } from '@/user/db';
import { useCollection } from '@/user/hooks';

/**
 * One collection — what is in it, and the only place it can be changed
 * (spec §6.9).
 *
 * §6.9 gives collections no screen of their own: the shipped sets "play as
 * playlists" and a custom one is built by adding surahs from the Listen list.
 * That leaves exactly one thing with nowhere to live — *un*building one — so
 * this is the detail view and the editor at once rather than a reader with an
 * edit mode behind a button.
 *
 * The decisions:
 *
 * - **Play asks `wholeSurahOf` first.** A collection that is exactly one whole
 *   surah plays gaplessly as a single file; anything else plays as an ayah
 *   queue. That choice already belongs to `src/audio/playlists.ts` and is not
 *   re-litigated here — this screen only honours it, so the Play button on
 *   Al-Mulk and the Al-Mulk row in the Listen list start the same recording.
 * - **A shipped collection is not renameable, and not deletable.** `presetKey`
 *   is what a §6.7 plan (M6) stores to point at a set, so a name is part of its
 *   identity and a tombstone would break the pointer. Its items can still be
 *   reordered and removed: the order you recite Al-Kahf, Al-Mulk and
 *   As-Sajdah in is the user's, not the build's.
 * - **The name commits on blur, not per keystroke.** A write per character
 *   would be a hundred rows each claiming a fresh `updated_at`, which §7.3
 *   merges last-write-wins — and the field is reactive over the same row it is
 *   writing. One commit, when the user has stopped typing.
 * - **Arrows, not a drag.** `moveItem` writes one row and wants the ids either
 *   side of the drop; two buttons say exactly that with no gesture library, no
 *   measured rows, and a reachable target for anyone who cannot drag. A
 *   playlist is four items long — a drag handle would be the more expensive
 *   answer to a problem this list does not have.
 * - **Remove is immediate and unconfirmed; deleting the collection is not.**
 *   Removing an item is a tombstone of one row and is undone by adding the
 *   surah back from the list it came from. Deleting the collection throws away
 *   an arrangement, so it asks.
 *
 * What it deliberately does not do: it does not add ranges. Items arrive by
 * long-pressing a surah in the Listen list, which is the only place the corpus
 * is already on screen — a surah picker here would be a second copy of that
 * list. It does not reorder *collections*, which is the Listen index's job, and
 * it does not show per-ayah rows: an item is a range, and expanding Juz 'Amma
 * into 564 rows would describe the data rather than the playlist.
 */
export default function CollectionScreen() {
  const { collection: id } = useLocalSearchParams<{ collection: string }>();
  const collection = useCollection(id);

  if (!collection) {
    return (
      <ScreenRoot style={styles.missing}>
        <Stack.Screen
          options={{
            headerShown: true,
            title: 'Collection',
            headerTitleStyle: { fontFamily: fontFamily.semibold },
          }}
        />
        <Text variant="heading">This collection is gone</Text>
        <Text variant="caption" style={styles.muted}>
          It was deleted. The recitations it pointed at are all still there.
        </Text>
      </ScreenRoot>
    );
  }

  return <CollectionDetail key={collection.id} collection={collection} />;
}

function CollectionDetail({ collection }: { collection: Collection }) {
  const colors = useColors();
  const userDb = useUserDb();
  const quranDb = useQuranDb();
  const playback = usePlayback();

  const editable = collection.presetKey === null;
  const items = collection.items;

  // One corpus read per item, for the row labels. Synchronous, like everything
  // else drawn from `quran.db` (§9 — no skeleton for local content).
  const labels = useMemo(
    () => items.map((item) => describeRange(quranDb, item)),
    [items, quranDb]
  );

  const play = useCallback(() => {
    if (!playback) return;
    const surah = wholeSurahOf(quranDb, collection);
    if (surah !== null) {
      playback.playSurah(surah);
      return;
    }
    const queue = collectionQueue(quranDb, collection);
    if (queue.length === 0) return;
    playback.playFrom(queue[0], queue);
  }, [collection, playback, quranDb]);

  const moveUp = useCallback(
    (index: number) => {
      moveItem(userDb, collection.id, items[index].id, {
        afterId: items[index - 2]?.id ?? null,
        beforeId: items[index - 1].id,
      });
    },
    [collection.id, items, userDb]
  );

  const moveDown = useCallback(
    (index: number) => {
      moveItem(userDb, collection.id, items[index].id, {
        afterId: items[index + 1].id,
        beforeId: items[index + 2]?.id ?? null,
      });
    },
    [collection.id, items, userDb]
  );

  const confirmDelete = useCallback(() => {
    Alert.alert(
      'Delete this collection?',
      `${collection.name} and the order of its surahs will be gone. Nothing you have listened to or read is affected.`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteCollection(userDb, collection.id);
            router.back();
          },
        },
      ]
    );
  }, [collection.id, collection.name, userDb]);

  return (
    <ScreenRoot>
      <Stack.Screen
        options={{
          headerShown: true,
          title: collection.name,
          headerTitleStyle: { fontFamily: fontFamily.semibold },
        }}
      />

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          {editable ? (
            <NameField
              name={collection.name}
              onCommit={(next) => renameCollection(userDb, collection.id, next)}
            />
          ) : (
            <Text variant="title">{collection.name}</Text>
          )}
          <Text variant="caption" style={styles.muted}>
            {summary(items.length, collection.occasion)}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play ${collection.name} from the beginning.`}
          accessibilityState={{ disabled: items.length === 0 }}
          disabled={items.length === 0}
          onPress={play}
          style={({ pressed }) => [
            styles.play,
            {
              backgroundColor: items.length === 0 ? colors.base300 : colors.primary,
            },
            pressed && { opacity: 0.6 },
          ]}>
          <Text
            variant="bodyStrong"
            color={items.length === 0 ? 'baseContent' : 'primaryContent'}
            allowFontScaling={false}>
            ▶  Play
          </Text>
        </Pressable>

        {items.length === 0 ? (
          <View style={styles.empty}>
            <Text variant="body">There is nothing in this collection yet.</Text>
            <Text variant="caption" style={styles.muted}>
              Long-press a surah in the Listen list to add it here.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {items.map((item, index) => (
              <ItemRow
                key={item.id}
                item={item}
                label={labels[index]}
                first={index === 0}
                last={index === items.length - 1}
                onUp={() => moveUp(index)}
                onDown={() => moveDown(index)}
                onRemove={() => removeItem(userDb, item.id)}
              />
            ))}
          </View>
        )}

        {editable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete this collection."
            onPress={confirmDelete}
            style={({ pressed }) => [
              styles.delete,
              { borderColor: withAlpha(colors.error, 0.5) },
              pressed && { opacity: 0.6 },
            ]}>
            <Text variant="label" color="error">
              Delete collection
            </Text>
          </Pressable>
        ) : (
          <Text variant="caption" style={[styles.muted, styles.note]}>
            This collection ships with the app. You can reorder it, but it keeps its name.
          </Text>
        )}
      </ScrollView>
    </ScreenRoot>
  );
}

/** `4 surahs · Friday`, or what of that there is to say. */
function summary(count: number, occasion: string | null): string {
  const what = count === 1 ? '1 item' : `${count} items`;
  if (!occasion) return what;
  return `${what} · ${occasion}`;
}

/**
 * The name, editable in place.
 *
 * Its own component so the draft is local state: the row it writes to is
 * reactive, and holding the draft above would make every keystroke race a
 * re-read of the value being typed over. An empty name is refused rather than
 * written — a blank row in the Listen list is not a state the user asked for.
 */
function NameField({ name, onCommit }: { name: string; onCommit: (next: string) => void }) {
  const colors = useColors();
  const [draft, setDraft] = useState(name);

  return (
    <TextInput
      value={draft}
      onChangeText={setDraft}
      onBlur={() => {
        const next = draft.trim();
        if (!next) {
          setDraft(name);
          return;
        }
        if (next !== name) onCommit(next);
      }}
      returnKeyType="done"
      accessibilityLabel="Collection name"
      selectTextOnFocus
      style={[
        styles.name,
        { color: colors.baseContent, borderColor: colors.base300, backgroundColor: colors.base200 },
      ]}
    />
  );
}

/**
 * One range, with the three things that can be done to it.
 *
 * The arrows are hidden at the ends rather than greyed: a disabled button at
 * the top of every list is a control that never works, and the row keeps its
 * height either way because the controls are fixed-width.
 */
function ItemRow({
  item,
  label,
  first,
  last,
  onUp,
  onDown,
  onRemove,
}: {
  item: CollectionItem;
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}) {
  const colors = useColors();

  return (
    <View style={[styles.row, { borderColor: colors.base300, backgroundColor: colors.base200 }]}>
      <View style={styles.rowCopy}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {label}
        </Text>
        {/* The range itself, because an item's label is a surah name and its
            identity is the ayahs — two items on the same surah read alike. */}
        <Text variant="caption" style={[styles.muted, styles.keys]} accessibilityElementsHidden>
          {item.firstSurah}:{item.firstAyah}–{item.lastSurah}:{item.lastAyah}
        </Text>
      </View>

      <View style={styles.controls}>
        <View style={styles.slot}>
          {first ? null : (
            <Glyph glyph="▲" label={`Move ${label} up.`} onPress={onUp} />
          )}
        </View>
        <View style={styles.slot}>
          {last ? null : (
            <Glyph glyph="▼" label={`Move ${label} down.`} onPress={onDown} />
          )}
        </View>
        <Glyph
          glyph="✕"
          label={`Remove ${label} from this collection.`}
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
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.huge },
  missing: { padding: spacing.lg, gap: spacing.sm, justifyContent: 'center' },
  muted: { opacity: 0.7 },
  header: { gap: spacing.xs },
  name: {
    fontFamily: fontFamily.semibold,
    fontSize: 24,
    lineHeight: 32,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.field,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  play: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xl,
  },
  empty: { gap: spacing.xs },
  list: { gap: spacing.sm },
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
  rowCopy: { flex: 1, gap: 2 },
  keys: { fontSize: 11 },
  controls: { flexDirection: 'row', alignItems: 'center' },
  slot: { width: MIN_TOUCH_TARGET, alignItems: 'center' },
  glyph: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphText: { fontFamily: fontFamily.medium, fontSize: 15 },
  delete: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  note: { textAlign: 'center' },
});
