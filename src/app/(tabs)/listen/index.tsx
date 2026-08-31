import { Placeholder } from '@/components/ui/placeholder';
import { Screen } from '@/components/ui/screen';

/**
 * The Listen tab (spec §6.9) — listening as its own habit, often with the
 * screen locked, rather than a mode of reading.
 *
 * The engine it drives is not owned here. Playback lives in a provider above
 * the tab bar so the reader and this tab share one queue and one audio
 * instance; pressing play in the reader must populate the mini-player without
 * navigating here. See `NAVIGATION.md`, consequence 1.
 */
export default function ListenScreen() {
  return (
    <Screen title="Listen" subtitle="Reciters, playlists, and the player">
      <Placeholder
        milestone="M4"
        sections="§6.9"
        holds={[
          'Reciter picker, then that reciter’s 114 surahs as a track list',
          'Built-in collections — Juz ’Amma, Al-Kahf, Al-Mulk, the night set',
          'Custom playlists over any ayah ranges, reorderable',
          'The full player, with the reciter’s artwork on the evergreen panel',
          'Sleep timer, repeat, speed, and an optional text panel',
          'Background playback with lock-screen controls, and downloads',
        ]}
      />
    </Screen>
  );
}
