import { Stack } from 'expo-router';
import { useMemo } from 'react';

import { useColors } from '@/theme/theme-provider';
import { fontFamily } from '@/theme/typography';

/**
 * Screen options shared by all five tab stacks.
 *
 * Headers are off by default: the design language draws its own title blocks
 * (§5), and a native header would sit above content that already has one. A
 * screen that wants the native header — the reader does, for its back
 * affordance — turns it on for itself with `<Stack.Screen options>`.
 */
export function useTabStackOptions() {
  const colors = useColors();
  return useMemo(
    () => ({
      headerShown: false,
      contentStyle: { backgroundColor: colors.base100 },
      headerTitleStyle: { fontFamily: fontFamily.semibold },
    }),
    [colors.base100]
  );
}

/**
 * The stack inside a tab (spec §6.1).
 *
 * Every tab gets one, because a screen pushed from a tab must stay inside that
 * tab: pushing onto the *root* stack instead would slide the new screen over
 * the tab bar and drop the user out of the shell. It is also what makes
 * `NAVIGATION.md`'s fifth consequence mean anything — re-tapping the active tab
 * pops this stack back to its root, which is only a behaviour if there is a
 * stack to pop.
 *
 * A tab that needs per-screen options declares its own layout with these same
 * options rather than extending this one; see `(tabs)/quran/_layout.tsx`.
 */
export default function TabStack() {
  return <Stack screenOptions={useTabStackOptions()} />;
}
