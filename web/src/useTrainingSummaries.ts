import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalData } from './types';
import { apiWithMeta, ApiError } from './lib/api';
import { withTraining, type TrainingAnswer } from './lib/trainingFreshness';

type Ref<T> = { current: T };
export function useTrainingSummaries(user: string, ref: Ref<LocalData | undefined>, alive: Ref<boolean>,
  readController: Ref<AbortController>, commit: (change: (data: LocalData) => LocalData) => Promise<void>, lastPeerRefresh: Ref<number>) {
  const [trainingLoading, setTrainingLoading] = useState(false);
  const [trainingError, setTrainingError] = useState<string | null>(null);
  const [trainingResolved, setTrainingResolved] = useState(false);
  const trainingRequest = useRef<Promise<void> | null>(null);
  const trainingCacheAccount = useRef<string | null>(null);
  const trainingEtag = useRef<string | undefined>(undefined);
  const trainingLiveAccount = useRef<string | null>(null);
  useEffect(() => { trainingEtag.current = undefined; trainingLiveAccount.current = null; }, [user]);
  const loadTrainingSummaries = useCallback(async (force?: boolean) => {
    if (!user) return;
    if (!navigator.onLine) {
      // Offline there will be no live answer; show what is cached instead of loading forever.
      setTrainingResolved(true);
      return;
    }
    if (trainingRequest.current) return trainingRequest.current;
    if (force) trainingEtag.current = undefined;
    setTrainingLoading(true);
    setTrainingError(null);
    const signal = readController.current.signal;
    const task = (async () => {
      try {
        // The server's stored answer is for a device that has none of its own; any other goes straight to the live one.
        if (trainingCacheAccount.current !== user && !ref.current?.state.trainingSyncedAt) {
          try {
            const cached = await apiWithMeta<TrainingAnswer>('/training/summary?cacheOnly=true', { signal });
            if (cached.data && alive.current && ref.current?.state.id === user) await commit(current => withTraining(current, cached.data!));
          } catch (error) {
            if (error instanceof ApiError && [401, 403].includes(error.status)) throw error;
            // The optional snapshot must not prevent the authoritative live read.
          }
        }
        trainingCacheAccount.current = user;
        if (signal.aborted || !alive.current || ref.current?.state.id !== user) return;
        const url = force ? '/training/summary?force=true' : '/training/summary';
        const res = await apiWithMeta<TrainingAnswer>(url, {
          signal,
          headers: trainingEtag.current ? { 'If-None-Match': trainingEtag.current } : undefined
        });
        if (!alive.current || ref.current?.state.id !== user) return;
        trainingLiveAccount.current = user;
        if (res.etag) trainingEtag.current = res.etag;
        lastPeerRefresh.current = Date.now();
        if (res.data && alive.current) {
          await commit(current => withTraining(current, res.data!));
        }
      } catch (ex) {
        if (alive.current) {
          setTrainingError(ex instanceof Error ? ex.message : 'Workout training summaries are temporarily unavailable.');
        }
      } finally {
        if (alive.current) {
          setTrainingLoading(false);
          setTrainingResolved(true);
        }
      }
    })().finally(() => {
      trainingRequest.current = null;
    });
    trainingRequest.current = task;
    return task;
  }, [commit, user]);
  return { loadTrainingSummaries, trainingLoading, trainingError, trainingResolved, trainingLiveAccount };
}
