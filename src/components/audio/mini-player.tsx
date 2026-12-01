import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePlayback } from '@/audio/player';
import { useAudioSettings } from '@/audio/preferences';
import { Text } from '@/components/ui/text';
import { useQuranDb } from '@/quran/db';
import { getChapter } from '@/quran/queries';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';

/**
 * The mini-player (spec §6.9) — SETTLED. `NAVIGATION.md` consequence 2 was the
 * milestone's main engineering risk; this file is the answer.
 *
 * ## What the platform gives us
 *
 * `NativeTabs.BottomAccessory` is exactly Apple's
 * `UITabBarController.bottomAccessory` — the Apple Music slot, with liquid
 * glass and the tab bar's minimize behaviour for free. It is **iOS 26+ only**:
 * `react-native-screens` implements it in `TabsHost.ios` and nowhere else.
 * Android and older iOS get nothing, and the tab bar's height **cannot be
 * measured** (still listed as a known limitation of the native tabs API), so
 * the obvious fallback — one floating bar in the root layout, positioned above
 * the tab bar — cannot find the edge it needs to sit on.
 *
 * ## The answer: the mini-player is a property of the screen, not of the bar
 *
 * Mounted **in flow** as the last child of `ScreenRoot`, it never needs to know
 * the tab bar's height, because a tab screen's own content box already ends
 * where the bar begins:
 *
 * - **Android** — `expo-router` wraps each tab's content in
 *   `react-native-screens`' `SafeAreaView` with `edges={{ bottom: true }}`, and
 *   Material's `BottomNavigationView` takes its height out of the content area
 *   rather than overlaying it. The bottom of the content box *is* the top of
 *   the tab bar. Nothing to measure.
 * - **iOS 18–25** — the tab bar is translucent and content runs behind it, so
 *   in-flow alone would put the bar under the glass. But UIKit gives a tab bar
 *   controller's child the bar in its *safe-area* inset, and `expo-router`
 *   mounts a `SafeAreaProvider` per tab screen — so `insets.bottom` here is the
 *   number we need, without asking for the one the API will not give.
 * - **iOS 26+** — none of the above. `MINI_PLAYER_IS_NATIVE` is true, nothing
 *   renders in the screen, and `(tabs)/_layout.tsx` hands this same component
 *   to `NativeTabs.BottomAccessory` instead. Doing it by hand there would mean
 *   reimplementing liquid glass and losing the minimize behaviour.
 *
 * ## Why the same component serves all three
 *
 * `BottomAccessory` renders **two copies** of its content — `regular` and
 * `inline` — and state is not shared between them, so an accessory that keeps
 * state desynchronises against itself. `MiniPlayer` keeps none: the coarse
 * state comes from the one engine above the tabs (`usePlayback`), the playhead
 * is a separate external store it does not read, and the surah name is a
 * synchronous corpus read. That constraint cost nothing because M3 had already
 * put playback above the tabs for a different reason.
 *
 * The in-flow mount is also why nothing had to be wired into five tabs:
 * `ScreenRoot` is the single door every tab screen already goes through.
 *
 * **Not yet verified on hardware.** The Android geometry above is read out of
 * `expo-router`'s and `react-native-screens'' own source rather than measured on
 * a phone, and the iOS paths cannot be checked at all until there is a Mac. See
 * the end of `NAVIGATION.md`.
 */

/**
 * True where the OS owns the mini-player slot, which is iOS 26 and later.
 *
 * `Platform.Version` is a string like `"26.0"` on iOS; `parseInt` is the
 * documented way to compare it. Read at module scope because an OS version does
 * not change while the app is running.
 */
export const MINI_PLAYER_IS_NATIVE =
  Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;

/** `regular` is the bar; `inline` is iOS 26's compact placement beside the tabs. */
export type MiniPlayerPlacement = 'regular' | 'inline';

/**
 * The in-flow mount, for Android and iOS below 26.
 *
 * Rendered by `ScreenRoot` rather than by each screen. Returns null where the
 * OS owns the slot, so the two mounts can never both be on screen.
 */
export function MiniPlayerSlot() {
  const insets = useSafeAreaInsets();

  if (MINI_PLAYER_IS_NATIVE) return null;

  return (
    <MiniPlayer
      // Android's content box stops at the tab bar; iOS 18–25's runs behind it,
      // and the inset UIKit reports for a tab bar controller's child is the
      // height of what it runs behind. See the note above.
      style={Platform.OS === 'ios' ? { marginBottom: insets.bottom } : undefined}
    />
  );
}

/**
 * The bar itself. Stateless by contract — see the note above on why.
 *
 * Nothing renders until something has been played: a permanent transport is a
 * player, and §6.9 keeps Listen a separate tab precisely so that reading
 * screens are not one.
 */
export function MiniPlayer({
  placement = 'regular',
  style,
}: {
  placement?: MiniPlayerPlacement;
  style?: object;
}) {
  const colors = useColors();
  const router = useRouter();
  const db = useQuranDb();
  const playback = usePlayback();
  const settings = useAudioSettings();

  const current = playback?.current ?? null;
  // Synchronous, by primary key, and only when the bar is actually up (§9).
  const chapter = current ? getChapter(db, current.surah) : null;

  if (!playback || !current) return null;

  const { playing, loading, error, toggle, next, stop } = playback;
  const glyph = loading ? '…' : playing ? '❙❙' : '▶';

  // iOS 26's inline placement is a single control beside the tab bar. There is
  // no room for a title, so it is play/pause and nothing else.
  if (placement === 'inline') {
    return (
      <Control
        label={playing ? 'Pause' : 'Play'}
        glyph={glyph}
        onPress={toggle}
        tint={colors.baseContent}
      />
    );
  }

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.base200,
          borderTopColor: withAlpha(colors.baseContent, 0.12),
        },
        style,
      ]}>
      {/*
        Tapping the body opens the player, which is what a mini-player does
        everywhere. This is not the thing `NAVIGATION.md` forbids: pressing
        *play* in the reader must not navigate, and does not. `/player` is a
        root modal rather than a Listen screen precisely so this works the same
        from every tab — tapping it mid-surah must not move you to Listen.
      */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open the player — ${chapter?.nameSimple ?? 'recitation'}, ayah ${current.ayah}`}
        onPress={() => router.navigate('/player')}
        style={({ pressed }) => [styles.copy, pressed && { opacity: 0.6 }]}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {chapter?.nameSimple ?? `Surah ${current.surah}`}
          <Text variant="bodyStrong" style={{ color: withAlpha(colors.baseContent, 0.5) }}>
            {`  ${current.surah}:${current.ayah}`}
          </Text>
        </Text>
        <Text
          variant="caption"
          numberOfLines={1}
          style={{ color: error ? colors.error : withAlpha(colors.baseContent, 0.65) }}>
          {error ?? settings.reciter?.name ?? ''}
        </Text>
      </Pressable>

      <Control
        label={playing ? 'Pause' : 'Play'}
        glyph={glyph}
        onPress={toggle}
        tint={colors.baseContent}
      />
      <Control label="Next ayah" glyph="▶▶" onPress={next} tint={colors.baseContent} size={12} />
      <Control label="Stop" glyph="✕" onPress={stop} tint={colors.baseContent} size={12} />
    </View>
  );
}

function Control({
  label,
  glyph,
  onPress,
  tint,
  size = 15,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
  tint: string;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.control, pressed && { opacity: 0.5 }]}>
      <Text style={{ color: tint, fontSize: size }}>{glyph}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, paddingVertical: spacing.xs },
  control: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
