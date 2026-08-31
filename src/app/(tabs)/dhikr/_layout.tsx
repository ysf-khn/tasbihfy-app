import { Stack } from 'expo-router';

import { useTabStackOptions } from '@/components/navigation/tab-stack';

/**
 * The Dhikr tab's stack. Like the Quran tab's, it exists only because one of
 * its screens is a modal: the dhikr editor opens from the list and from inside
 * a count, and neither should lose its place to reach it.
 */
export default function DhikrLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[id]" />
      <Stack.Screen
        name="edit"
        options={{ presentation: 'modal', headerShown: true, title: 'Dhikr' }}
      />
    </Stack>
  );
}
