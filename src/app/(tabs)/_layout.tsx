import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { usePlayback } from '@/audio/player';
import { MINI_PLAYER_IS_NATIVE, MiniPlayer } from '@/components/audio/mini-player';
import { withAlpha } from '@/theme/color-utils';
import { useColors } from '@/theme/theme-provider';
import { fontFamily } from '@/theme/typography';

/**
 * The five tabs of spec §6.1: Home · Quran · Listen · Prayer · Dhikr, on the
 * platform's own tab bar. `NAVIGATION.md` records why this shape and what it
 * costs; the notes below are only what this file has to get right.
 *
 * **Icons come from the system where a system glyph exists**, so the bar reads
 * as native on each platform rather than as one icon set imposed on both. Two
 * tabs have no glyph in either set — SF Symbols has no mosque and no tasbih,
 * and Material has no tasbih — so Prayer (on iOS) and Dhikr (on both) ship
 * rasters exported from the app's own geometry by `scripts/generate-tab-icons.mjs`.
 * That is the §5.3 exception for OS-owned chrome, not a general licence: a
 * native tab bar cannot host a Skia canvas.
 *
 * **Colours come from our theme, not from `DynamicColorIOS`.** Expo's guidance
 * for the iOS 26 liquid-glass bar is to hand it a dynamic colour so it follows
 * the system appearance, but this app's light/dark is a *user* preference
 * (§6.8) that can disagree with the system's. A dynamic colour would leave the
 * tab bar light while the app is dark.
 *
 * **There is no room to grow.** Android's tab bar caps at five items, which is
 * exactly what this is, so a sixth destination cannot be a tab — see §6.1 on
 * why nothing needs to be.
 *
 * **The mini-player's iOS 26 mount is here**, and only there. Everywhere else
 * it rides in `ScreenRoot`; `src/components/audio/mini-player.tsx` is the whole
 * argument.
 */

const PRAYER_ICON = {
  default: require('@/assets/images/tabs/prayer.png'),
  selected: require('@/assets/images/tabs/prayer-filled.png'),
};

const DHIKR_ICON = {
  default: require('@/assets/images/tabs/dhikr.png'),
  selected: require('@/assets/images/tabs/dhikr-filled.png'),
};

/**
 * iOS 26's accessory, which renders two copies of its child — one per
 * placement — with no state shared between them. `MiniPlayer` keeps no state
 * for exactly that reason, so the placement is the only thing to pass down.
 */
function AccessoryMiniPlayer() {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  return <MiniPlayer placement={placement} />;
}

export default function TabsLayout() {
  const colors = useColors();
  /*
    Whether the accessory exists at all, rather than whether it draws anything:
    an empty accessory still reserves its slot above the tab bar, so the slot
    has to come and go with the queue. This is the one place the tab navigator
    subscribes to playback, and it costs a re-render per ayah — the playhead is
    a separate store (`usePlayheadMs`) and does not reach here.
  */
  const playback = usePlayback();
  const accessory = MINI_PLAYER_IS_NATIVE && playback?.current != null;

  return (
    <NativeTabs
      tintColor={colors.primary}
      iconColor={withAlpha(colors.baseContent, 0.55)}
      backgroundColor={colors.base100}
      indicatorColor={withAlpha(colors.primary, 0.16)}
      rippleColor={withAlpha(colors.primary, 0.12)}
      // Only the family: each platform's own label size is the right one.
      labelStyle={{ fontFamily: fontFamily.medium }}
      // iOS 18 and earlier let the bar go transparent at a scroll edge, which
      // shows content through it on any screen short enough not to scroll.
      disableTransparentOnScrollEdge>
      {accessory ? (
        <NativeTabs.BottomAccessory>
          <AccessoryMiniPlayer />
        </NativeTabs.BottomAccessory>
      ) : null}

      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'house', selected: 'house.fill' }}
          md={{ default: 'home', selected: 'home_filled' }}
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="quran">
        <NativeTabs.Trigger.Label>Quran</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'book.closed', selected: 'book.closed.fill' }}
          md="menu_book"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="listen">
        <NativeTabs.Trigger.Label>Listen</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="headphones" md="headphones" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="prayer">
        <NativeTabs.Trigger.Label>Prayer</NativeTabs.Trigger.Label>
        {/* Android has a Material mosque; iOS has none, so it takes the raster. */}
        <NativeTabs.Trigger.Icon src={PRAYER_ICON} md="mosque" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="dhikr">
        <NativeTabs.Trigger.Label>Dhikr</NativeTabs.Trigger.Label>
        {/* The rub el hizb — no system set has a tasbih, and the app's own mark
            is the better answer anyway. */}
        <NativeTabs.Trigger.Icon src={DHIKR_ICON} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
