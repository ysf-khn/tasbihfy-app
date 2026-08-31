/**
 * The download manager (spec §4.3).
 *
 * §4.3 asks for exactly five things and this is all of them: per-item progress,
 * pause/resume, retry, a Wi-Fi-only toggle, and a storage screen with per-pack
 * delete. What it is not is a general-purpose transfer library — every pack in
 * this app is built out of many small units, so the manager's whole model is
 * "run one job at a time, in units, and let it be interrupted between them".
 *
 * Three consequences worth stating:
 *
 * - **One job at a time.** Six parallel downloads finish no sooner on a phone
 *   and make every progress bar lie. The queue is visible, which is the honest
 *   version of the same thing.
 * - **Pause is cancel plus a promise.** Nothing here can resume a half-written
 *   file, because nothing here writes one: a paused job stops at a unit
 *   boundary and a resumed job skips what is on disk. That is why a pack is
 *   never corrupt and why "retry" and "resume" are the same button.
 * - **Wi-Fi only is a gate, not an error.** A queued job on cellular says it is
 *   waiting for Wi-Fi and starts on its own when Wi-Fi arrives (§9's calm,
 *   specific tone), rather than failing and asking to be pressed again.
 */

import { getNetworkStateAsync, NetworkStateType } from 'expo-network';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useMMKVBoolean } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

import type { PackId, PackJob, PackProgress, PackStatus } from './types';

interface PackManager {
  /** Progress for every pack the manager knows about this launch. */
  progress: Map<PackId, PackProgress>;
  /** Queue a job. Queueing one already running or ready is a no-op. */
  start: (job: PackJob) => void;
  /** Stop at the next unit boundary, keeping what is on disk. */
  pause: (id: PackId) => void;
  /** Drop a queued or paused job entirely. */
  cancel: (id: PackId) => void;
  wifiOnly: boolean;
  setWifiOnly: (next: boolean) => void;
  /** True when the manager is holding jobs back for Wi-Fi. */
  waitingForWifi: boolean;
}

const PackManagerContext = createContext<PackManager | null>(null);

export function usePackManager(): PackManager {
  const manager = use(PackManagerContext);
  if (!manager) throw new Error('usePackManager must be used inside <PackManagerProvider>');
  return manager;
}

/** Progress for one pack, or a resting `absent`. */
export function usePackProgress(id: PackId): PackProgress {
  const { progress } = usePackManager();
  return progress.get(id) ?? { id, status: 'absent', fraction: 0, message: null };
}

const IDLE: PackProgress = { id: '', status: 'absent', fraction: 0, message: null };

export function PackManagerProvider({ children }: { children: ReactNode }) {
  const [wifiOnly, setStoredWifiOnly] = useMMKVBoolean(KV_KEYS.packsWifiOnly, kv);
  const [progress, setProgress] = useState<Map<PackId, PackProgress>>(new Map());
  const [waitingForWifi, setWaitingForWifi] = useState(false);

  const queue = useRef<PackJob[]>([]);
  const running = useRef<PackId | null>(null);
  const cancelled = useRef<Set<PackId>>(new Set());
  const pumping = useRef(false);

  const update = useCallback((id: PackId, patch: Partial<PackProgress>) => {
    setProgress((current) => {
      const next = new Map(current);
      next.set(id, { ...IDLE, ...current.get(id), id, ...patch });
      return next;
    });
  }, []);

  /**
   * Whether the network allows a download right now.
   *
   * Unknown counts as allowed: refusing to download because the connection type
   * could not be read would be the app inventing a reason to do nothing.
   */
  const allowedNow = useCallback(async () => {
    if (!(wifiOnly ?? false)) return true;
    try {
      const state = await getNetworkStateAsync();
      if (!state.isConnected) return false;
      return state.type === NetworkStateType.WIFI || state.type === NetworkStateType.ETHERNET;
    } catch {
      return true;
    }
  }, [wifiOnly]);

  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;

    try {
      while (queue.current.length > 0) {
        if (!(await allowedNow())) {
          setWaitingForWifi(true);
          for (const job of queue.current) {
            update(job.id, {
              status: 'queued',
              message: 'Waiting for Wi‑Fi.',
            });
          }
          return;
        }
        setWaitingForWifi(false);

        const job = queue.current.shift();
        if (!job) return;
        if (cancelled.current.has(job.id)) {
          cancelled.current.delete(job.id);
          continue;
        }

        running.current = job.id;
        update(job.id, { status: 'downloading', message: null });

        try {
          await job.run({
            onProgress: (done, total) =>
              update(job.id, {
                status: 'downloading',
                fraction: total > 0 ? Math.min(1, done / total) : 0,
              }),
            isCancelled: () => cancelled.current.has(job.id),
          });

          if (cancelled.current.has(job.id)) {
            cancelled.current.delete(job.id);
            update(job.id, { status: 'paused', message: 'Paused.' });
          } else {
            update(job.id, { status: 'ready', fraction: 1, message: null });
          }
        } catch (error) {
          cancelled.current.delete(job.id);
          update(job.id, {
            status: 'failed',
            // §9: calm and specific. The job raises the sentence; the manager
            // never shows a raw error.
            message:
              error instanceof Error && error.message
                ? error.message
                : 'That download stopped part way. What arrived is kept — try again.',
          });
        } finally {
          running.current = null;
        }
      }
    } finally {
      pumping.current = false;
    }
  }, [allowedNow, update]);

  const start = useCallback(
    (job: PackJob) => {
      cancelled.current.delete(job.id);
      const status = progress.get(job.id)?.status;
      if (status === 'downloading' || status === 'queued') return;
      if (running.current === job.id) return;

      queue.current.push(job);
      update(job.id, { status: 'queued', message: null });
      void pump();
    },
    [progress, pump, update]
  );

  const pause = useCallback(
    (id: PackId) => {
      cancelled.current.add(id);
      queue.current = queue.current.filter((job) => job.id !== id);
      if (running.current !== id) update(id, { status: 'paused', message: 'Paused.' });
    },
    [update]
  );

  const cancel = useCallback(
    (id: PackId) => {
      cancelled.current.add(id);
      queue.current = queue.current.filter((job) => job.id !== id);
      if (running.current !== id) {
        setProgress((current) => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
      }
    },
    []
  );

  // A queue held back for Wi-Fi has to notice Wi-Fi arriving. Foreground is the
  // only moment the app is allowed to care — a download that starts itself in
  // the background is a surprise on someone's data plan.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && queue.current.length > 0) void pump();
    });
    return () => subscription.remove();
  }, [pump]);

  const value = useMemo<PackManager>(
    () => ({
      progress,
      start,
      pause,
      cancel,
      wifiOnly: wifiOnly ?? false,
      setWifiOnly: (next: boolean) => {
        setStoredWifiOnly(next);
        if (!next) void pump();
      },
      waitingForWifi,
    }),
    [progress, start, pause, cancel, wifiOnly, setStoredWifiOnly, pump, waitingForWifi]
  );

  return <PackManagerContext value={value}>{children}</PackManagerContext>;
}

/** The statuses a control should read as "there is nothing to press". */
export function isBusy(status: PackStatus): boolean {
  return status === 'queued' || status === 'downloading';
}
