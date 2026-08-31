import { Stack } from 'expo-router';

import { useTabStackOptions } from '@/components/navigation/tab-stack';

/**
 * The Quran tab's stack.
 *
 * Everything here is inside the tab, not over it (`NAVIGATION.md`): a screen
 * pushed from a tab has to stay in that tab, and pushing onto the root stack
 * would slide it over the tab bar.
 *
 * Four of these are modals rather than pushes, and for the same reason the
 * display sheet always was — they are things you do *to* the ayah you are
 * looking at, not places you go. Coming back has to land exactly where you
 * were, in either of the reader's two views (§6.11).
 */
export default function QuranLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[surah]" />
      <Stack.Screen name="search" />
      <Stack.Screen name="bookmarks" />
      <Stack.Screen name="downloads" />
      <Stack.Screen
        name="display"
        options={{ presentation: 'modal', headerShown: true, title: 'Reading' }}
      />
      <Stack.Screen
        name="jump"
        options={{ presentation: 'modal', headerShown: true, title: 'Go to' }}
      />
      <Stack.Screen
        name="tafsir"
        options={{ presentation: 'modal', headerShown: true, title: 'Tafsir' }}
      />
      <Stack.Screen
        name="share"
        options={{ presentation: 'modal', headerShown: true, title: 'Share' }}
      />
    </Stack>
  );
}
