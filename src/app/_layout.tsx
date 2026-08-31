import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { QuranDbProvider } from '@/quran/db';
import { fontAssets } from '@/theme/fonts';
import { ThemeProvider, useTheme } from '@/theme/theme-provider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

function AppShell() {
  const { colors, mode } = useTheme();
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.base100);
  }, [colors.base100]);

  const navigationTheme = useMemo(() => {
    const base = mode === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: mode === 'dark',
      colors: {
        ...base.colors,
        primary: colors.primary,
        background: colors.base100,
        card: colors.base200,
        text: colors.baseContent,
        border: colors.base300,
        notification: colors.error,
      },
    };
  }, [mode, colors]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.base100 }}>
      <NavigationThemeProvider value={navigationTheme}>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        {/*
          The Quran corpus opens above the navigator so any screen can read it
          without a loading state (spec §9). The fallback is only ever seen on
          the very first launch, while the 38.8 MB database is copied out of the
          bundle — after that the open is a few milliseconds.
        */}
        <QuranDbProvider fallback={<View style={{ flex: 1, backgroundColor: colors.base100 }} />}>
          {/*
            The root stack holds one route that matters — `(tabs)`, the five-tab
            shell of §6.1 — plus the two developer reference screens, which are
            pushed *over* the tab bar because they are not destinations.

            The Quran playback engine mounts here too when it is built (M4),
            above the tabs rather than inside either of the two that use it:
            Quran and Listen are two entry points to one queue, and a player
            owned by a tab would become two players. See NAVIGATION.md.
          */}
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="design-check"
              options={{ headerShown: true, title: 'Design foundation' }}
            />
            <Stack.Screen
              name="quran-check"
              options={{ headerShown: true, title: 'Quran corpus' }}
            />
          </Stack>
        </QuranDbProvider>
      </NavigationThemeProvider>
    </GestureHandlerRootView>
  );
}
