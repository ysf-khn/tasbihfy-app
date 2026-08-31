import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeadingRule } from '@/components/geometry/ornaments';
import { Text } from '@/components/ui/text';
import { useColors } from '@/theme/theme-provider';
import { spacing } from '@/theme/tokens';

/**
 * The root of a screen inside a tab.
 *
 * The wiring here is not decoration — the native tab bar imposes a contract on
 * what a tab's screen may look like, and getting it wrong is invisible until it
 * is on a device:
 *
 * - **The scrollable must be findable as the screen's first child.** That is
 *   what gives iOS its automatic content-inset adjustment and what makes
 *   re-tapping the active tab scroll back to the top. React Native would
 *   normally flatten this wrapper out of the native view tree, so it is marked
 *   `collapsable={false}`.
 * - **Only the top edge is ours.** The tab bar owns the bottom: Android wraps
 *   tab content in its own safe-area view for the bottom inset, and iOS folds it
 *   into the scroll view's adjusted content inset. Adding `bottom` here would
 *   pad it twice. The tab bar's height cannot be measured (an acknowledged
 *   limitation of the native tabs API), so nothing may depend on knowing it.
 *
 * Unverified on hardware — see the note in `NAVIGATION.md`.
 */
export function ScreenRoot({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <SafeAreaView
      edges={['top']}
      collapsable={false}
      style={[styles.root, { backgroundColor: colors.base100 }, style]}>
      {children}
    </SafeAreaView>
  );
}

type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  /** Sits at the trailing edge of the title row — a gear, a mode toggle. */
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** The title block. Separate from `Screen` so a list screen can pass it as a header. */
export function ScreenHeader({ title, subtitle, action, style }: ScreenHeaderProps) {
  return (
    <View style={style}>
      <View style={styles.titleRow}>
        <Text variant="display" style={styles.title}>
          {title}
        </Text>
        {action}
      </View>
      {subtitle ? (
        <Text variant="caption" style={styles.subtitle}>
          {subtitle}
        </Text>
      ) : null}
      <HeadingRule />
    </View>
  );
}

type ScreenProps = ScreenHeaderProps & {
  contentStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * A screen whose content scrolls as one block. Screens that own a list should
 * use `ScreenRoot` with the list's `ListHeaderComponent` instead — a list inside
 * a `ScrollView` virtualises nothing.
 */
export function Screen({ title, subtitle, action, contentStyle, children }: ScreenProps) {
  return (
    <ScreenRoot>
      <ScrollView contentContainerStyle={[styles.content, contentStyle]}>
        <ScreenHeader title={title} subtitle={subtitle} action={action} />
        {children}
      </ScrollView>
    </ScreenRoot>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    padding: spacing.lg,
    gap: spacing.xl,
    paddingBottom: spacing.huge,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: { flexShrink: 1 },
  subtitle: { opacity: 0.7 },
});
