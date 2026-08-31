import { Stack } from 'expo-router';

import { useTabStackOptions } from '@/components/navigation/tab-stack';

/**
 * The Quran tab's stack. Identical to the other four except for one screen:
 * the display sheet is presented as a modal, so it can be opened from the surah
 * index and from inside the reader without either losing its place.
 */
export default function QuranLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[surah]" />
      <Stack.Screen
        name="display"
        options={{ presentation: 'modal', headerShown: true, title: 'Display' }}
      />
    </Stack>
  );
}
