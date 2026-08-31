import { Placeholder } from '@/components/ui/placeholder';
import { Screen } from '@/components/ui/screen';

/**
 * The Prayer tab (spec §6.5). Everything here is computed on device with the
 * `adhan` library — no prayer-times API, no cache tables — so it works from
 * first launch in airplane mode.
 */
export default function PrayerScreen() {
  return (
    <Screen title="Prayer" subtitle="Times, qibla, and the prayer log">
      <Placeholder
        milestone="M5"
        sections="§6.5"
        holds={[
          'Today’s five times and the next-prayer countdown',
          'Monthly timetable, with the calculation method named',
          'Qibla compass with true-heading correction and a haptic on alignment',
          'Tap to log a prayer, feeding the streak',
          'Per-prayer adhan or reminder notifications',
          'Saved locations for home and travel, geocoded once then offline',
        ]}
      />
    </Screen>
  );
}
