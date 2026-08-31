/**
 * Whether the first run has happened (spec §6.12).
 *
 * The flag is deliberately thin, because the flow's four rules make it thin:
 *
 * 1. **It never blocks.** Every screen is skippable, and skipping leaves the app
 *    fully usable on the defaults — which are already seeded into `profile` and
 *    `goals` by the first migration. So "skipped" and "finished" are the same
 *    state as far as the rest of the app is concerned, and both set this flag.
 * 2. **No account, ever, at any point.** Nothing here goes off the device.
 * 3. **It works offline**, like the rest of the app. The one step that would
 *    benefit from a network — location, for the calculation method — is M5's,
 *    and is not in this flow yet.
 * 4. **Everything it sets is changeable later**, so this flag only records that
 *    the user has been asked once. Nothing keys off it but the first launch.
 */

import { useMMKVBoolean } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

export function useOnboardingSeen(): boolean {
  const [seen] = useMMKVBoolean(KV_KEYS.onboardingSeen, kv);
  return seen ?? false;
}

export function markOnboardingSeen(): void {
  kv.set(KV_KEYS.onboardingSeen, true);
}

/** For a device being set up again, and for Settings' "show me that again". */
export function resetOnboarding(): void {
  kv.remove(KV_KEYS.onboardingSeen);
}
