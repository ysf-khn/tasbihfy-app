import { Placeholder } from '@/components/ui/placeholder';
import { Screen } from '@/components/ui/screen';

/**
 * The Dhikr tab (spec §6.3, §6.6). One tab covering what the web app splits
 * across four sections — counter, adhkar, duas, 99 Names — because they are one
 * mental category and only a web nav bar has room to separate them (§6.1).
 */
export default function DhikrScreen() {
  return (
    <Screen title="Dhikr" subtitle="Counter, adhkar, duas, and the 99 Names">
      <Placeholder
        milestone="M2"
        sections="§6.3, §6.6"
        holds={[
          'Tap-anywhere counter with haptics, targets, and milestones',
          'Volume-button counting and a screen-off mode',
          'Saved and preset dhikrs, autosaved on every tap',
          'Morning and evening adhkar as sessions with per-item counters',
          'Hisnul Muslim duas with favourites',
          'The 99 Names, and share cards for all of it',
        ]}
      />
    </Screen>
  );
}
