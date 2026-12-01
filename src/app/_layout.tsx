import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { PlaybackProvider } from '@/audio/player';
import { OnboardingFlow } from '@/onboarding/flow';
import { PackManagerProvider } from '@/packs/manager';
import { useOnboardingSeen } from '@/onboarding/state';
import { QuranDbProvider } from '@/quran/db';
import { fontAssets } from '@/theme/fonts';
import { ThemeProvider, useTheme } from '@/theme/theme-provider';
import { UserDbProvider } from '@/user/db';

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
            The writable user database (§4.4) — counts, goals, the activity
            ledger. Nested inside the corpus rather than beside it because both
            publish through their own context and the inner one wins
            `useSQLiteContext()`; keeping the writable database innermost means
            a stray `useSQLiteContext()` reaches the database that is safe to
            write to rather than the read-only corpus.

            Its fallback is a frame at most: there is nothing to copy, and the
            first-launch migration creates empty tables.
          */}
          <UserDbProvider fallback={<View style={{ flex: 1, backgroundColor: colors.base100 }} />}>
            {/*
              The download manager (§4.3) and the playback engine (§6.9), both
              above the tabs and in that order — a download job can be started
              from the player's own "download this surah", so the manager has to
              be the outer one.

              The player is above the tabs rather than inside either of the two
              that use it: Quran and Listen are two entry points to one queue,
              and a player owned by a tab would become two players fighting over
              the speaker. See NAVIGATION.md.
            */}
            <PackManagerProvider>
              <PlaybackProvider>
                <FirstRun>
                  {/*
                    The root stack holds one route that matters — `(tabs)`, the
                    five-tab shell of §6.1 — plus the two developer reference
                    screens, which are pushed *over* the tab bar because they
                    are not destinations.
                  */}
                  <Stack screenOptions={{ headerShown: false }}>
                    <Stack.Screen name="(tabs)" />
                    {/*
                      The full player (§6.9) is a root route for the same reason
                      the engine is a root provider: it is opened from the
                      mini-player, which rides on every tab, so owning it from
                      Listen would throw a reader out of the Quran tab to reach
                      it. Modal because it is something you open and dismiss,
                      not a place in the hierarchy — and because that is how it
                      covers the tab bar.
                    */}
                    <Stack.Screen name="player" options={{ presentation: 'modal' }} />
                    <Stack.Screen
                      name="design-check"
                      options={{ headerShown: true, title: 'Design foundation' }}
                    />
                    <Stack.Screen
                      name="quran-check"
                      options={{ headerShown: true, title: 'Quran corpus' }}
                    />
                  </Stack>
                </FirstRun>
              </PlaybackProvider>
            </PackManagerProvider>
          </UserDbProvider>
        </QuranDbProvider>
      </NavigationThemeProvider>
    </GestureHandlerRootView>
  );
}

/**
 * The first run (spec §6.12).
 *
 * Onboarding replaces the navigator rather than sitting on top of it as a
 * route, because it is not a destination: there is nothing to navigate back to
 * before it, and a route would have to be guarded on every tab. It renders
 * inside both database providers because its last act is a write — the chosen
 * practices and their intentions (§4.4) — and above the tabs because the five
 * of them mount eagerly (§6.1), which there is no reason to pay for behind a
 * screen the user has not finished.
 *
 * Skipping counts as finishing. §6.12 rule 1: it never blocks, and the defaults
 * the first migration seeded are already a working app.
 */
function FirstRun({ children }: { children: ReactNode }) {
  const seen = useOnboardingSeen();
  const [done, setDone] = useState(false);

  if (seen || done) return <>{children}</>;
  return <OnboardingFlow onDone={() => setDone(true)} />;
}
