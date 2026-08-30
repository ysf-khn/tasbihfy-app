/**
 * Font asset map consumed by `useFonts` in the root layout. Keys must match
 * `fontFamily` in `./typography`.
 */
export const fontAssets = {
  'Bricolage-Regular': require('@/assets/fonts/BricolageGrotesque-Regular.ttf'),
  'Bricolage-Medium': require('@/assets/fonts/BricolageGrotesque-Medium.ttf'),
  'Bricolage-SemiBold': require('@/assets/fonts/BricolageGrotesque-SemiBold.ttf'),
  'Bricolage-Bold': require('@/assets/fonts/BricolageGrotesque-Bold.ttf'),
  'Amiri-Regular': require('@/assets/fonts/Amiri-Regular.ttf'),
  'Amiri-Bold': require('@/assets/fonts/Amiri-Bold.ttf'),

  // Quran scripts, from QUL. See fontFamily in ./typography for which script
  // each one renders and why.
  UthmanicHafs: require('@/assets/fonts/UthmanicHafs-Regular.ttf'),
  IndoPak: require('@/assets/fonts/IndoPakNastaleeq-Regular.ttf'),
} as const;
