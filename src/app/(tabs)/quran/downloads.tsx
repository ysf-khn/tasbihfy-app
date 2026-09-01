import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Switch, View } from 'react-native';

import { surahDownloadState } from '@/audio/files';
import { useAudioSettings } from '@/audio/preferences';
import { useReciters, type Reciter } from '@/audio/reciters';
import { HeadingRule } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import {
  audioPackId,
  downloadSurahAudio,
  formatBytes,
  isBusy,
  removeSurahAudio,
  storageLines,
  usePackManager,
  usePackProgress,
} from '@/packs';
import { useQuranDb } from '@/quran/db';
import { useChapters } from '@/quran/hooks';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';

/**
 * Downloads and storage (spec §4.3's download manager and storage screen).
 *
 * §4.3 asks for per-item progress, pause/resume, retry, a Wi-Fi-only toggle and
 * per-pack delete, and this is where all five are visible at once. It is
 * reached from the reader's Audio settings rather than being a tab: five tabs
 * is Android's ceiling (§6.1) and a storage screen is not a destination.
 *
 * **A downloaded surah and a streamed one are the same files.** §4.3's
 * cache-as-you-play means listening fills this directory whether or not anyone
 * pressed download, so the counts here move on their own — which is why the
 * state is measured off the disk rather than remembered.
 */
export default function DownloadsScreen() {
  const colors = useColors();
  const chapters = useChapters();
  const manager = usePackManager();
  const audio = useAudioSettings();
  const reciters = useReciters();
  const [showAll, setShowAll] = useState(false);

  const lines = useMemo(
    () => storageLines(reciters),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the disk changes under us; the manager's progress is the signal.
    [manager.progress, reciters]
  );
  const total = lines.reduce((sum, line) => sum + line.bytes, 0);

  // No reciter means no recitation data in this build, so there is nothing to
  // download — the storage section above still has something to say, but a list
  // of 114 download buttons that cannot resolve a URL does not.
  const surahs = !audio.reciter ? [] : showAll ? chapters : chapters.slice(0, 12);

  return (
    <View style={[styles.root, { backgroundColor: colors.base100 }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Downloads' }} />

      <FlatList
        data={surahs}
        keyExtractor={(chapter) => String(chapter.id)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.toggleRow}>
              <View style={styles.toggleCopy}>
                <Text variant="bodyStrong">Download over Wi‑Fi only</Text>
                <Text variant="caption" style={styles.muted}>
                  Queued downloads wait, then carry on by themselves.
                </Text>
              </View>
              <Switch
                value={manager.wifiOnly}
                onValueChange={manager.setWifiOnly}
                accessibilityLabel="Download over Wi-Fi only"
                trackColor={{ true: colors.primary, false: colors.base300 }}
                thumbColor={colors.base100}
              />
            </View>

            <View>
              <Text variant="heading">On this device</Text>
              <HeadingRule />
              {lines.length === 0 ? (
                <Text variant="caption" style={[styles.muted, styles.pad]}>
                  Nothing downloaded yet. Everything the app needs to read is already built in.
                </Text>
              ) : (
                <View style={styles.storage}>
                  {lines.map((line) => (
                    <View key={line.key} style={styles.storageRow}>
                      <View style={styles.toggleCopy}>
                        <Text variant="bodyStrong">{line.label}</Text>
                        <Text variant="caption" style={styles.muted}>
                          {line.detail}
                        </Text>
                      </View>
                      <Text variant="label">{formatBytes(line.bytes)}</Text>
                      {line.remove ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${line.label}`}
                          onPress={() =>
                            Alert.alert(`Delete ${line.label}?`, 'You can download it again later.', [
                              { text: 'Keep', style: 'cancel' },
                              { text: 'Delete', style: 'destructive', onPress: line.remove! },
                            ])
                          }
                          style={styles.delete}>
                          <Text variant="caption" style={{ color: colors.error }}>
                            Delete
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                  <Text variant="caption" style={styles.muted}>
                    {formatBytes(total)} in total
                  </Text>
                </View>
              )}
            </View>

            <View>
              <Text variant="heading">
                {audio.reciter ? `Recitation · ${audio.reciter.name}` : 'Recitation'}
              </Text>
              <HeadingRule />
              {audio.reciter ? null : (
                <Text variant="caption" style={styles.muted}>
                  This build has no recitation data.
                </Text>
              )}
            </View>
          </View>
        }
        ListFooterComponent={
          chapters.length > surahs.length ? (
            <Pressable
              onPress={() => setShowAll(true)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.more,
                {
                  borderColor: colors.base300,
                  backgroundColor: pressed ? colors.base200 : 'transparent',
                },
              ]}>
              <Text variant="label" style={{ color: colors.primary }}>
                Show all 114 surahs
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item }) =>
          audio.reciter ? (
            <SurahRow
              reciter={audio.reciter}
              surah={item.id}
              name={item.nameSimple}
              ayahs={item.versesCount}
            />
          ) : null
        }
      />
    </View>
  );
}

/**
 * The reciter comes in as a prop rather than out of `useAudioSettings()` again:
 * the screen has already established there is one, and a row that re-derives it
 * would have to re-establish that 114 times.
 */
function SurahRow({
  reciter,
  surah,
  name,
  ayahs,
}: {
  reciter: Reciter;
  surah: number;
  name: string;
  ayahs: number;
}) {
  const colors = useColors();
  const quranDb = useQuranDb();
  const manager = usePackManager();
  const id = audioPackId(reciter.key, surah);
  const progress = usePackProgress(id);

  const state = useMemo(
    () => surahDownloadState(reciter, surah, ayahs),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the files change under us; progress is the signal.
    [reciter, surah, ayahs, progress.status, progress.fraction]
  );

  const busy = isBusy(progress.status);
  const fraction = busy ? progress.fraction : state.present / Math.max(1, state.total);

  return (
    <View style={[styles.surah, { borderColor: colors.base300 }]}>
      <View style={styles.toggleCopy}>
        <Text variant="bodyStrong">
          {surah}. {name}
        </Text>
        <Text variant="caption" style={styles.muted}>
          {busy
            ? `Downloading — ${Math.round(fraction * ayahs)} of ${ayahs} ayahs`
            : progress.status === 'failed'
              ? (progress.message ?? 'Stopped part way. What arrived is kept.')
              : state.complete
                ? `Offline · ${formatBytes(state.bytes)}`
                : state.present > 0
                  ? `${state.present} of ${ayahs} ayahs cached`
                  : `${ayahs} ayahs`}
        </Text>
      </View>

      {state.complete && !busy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${name}`}
          onPress={() =>
            Alert.alert(`Delete ${name}?`, 'You can download it again later.', [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => removeSurahAudio(reciter, surah),
              },
            ])
          }
          style={styles.delete}>
          <Text variant="caption" style={{ color: colors.error }}>
            Delete
          </Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={busy ? `Pause ${name}` : `Download ${name}`}
          onPress={() =>
            busy
              ? manager.pause(id)
              : manager.start({
                  id,
                  kind: 'audio',
                  run: (context) => downloadSurahAudio(quranDb, reciter, surah, ayahs, context),
                })
          }
          style={({ pressed }) => [
            styles.action,
            {
              backgroundColor: pressed ? withAlpha(colors.primary, 0.85) : colors.primary,
            },
          ]}>
          <Text variant="caption" style={{ color: colors.primaryContent }}>
            {busy ? 'Pause' : progress.status === 'failed' ? 'Retry' : 'Download'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { padding: spacing.lg, paddingBottom: spacing.huge, gap: spacing.sm },
  header: { gap: spacing.xxl, paddingBottom: spacing.lg },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  toggleCopy: { flex: 1, gap: 2 },
  muted: { opacity: 0.65 },
  pad: { paddingTop: spacing.lg },
  storage: { marginTop: spacing.lg, gap: spacing.md },
  storageRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  surah: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET,
    padding: spacing.lg,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  action: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
  },
  delete: { minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.md },
  more: {
    marginTop: spacing.lg,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
