import { useTimers } from '@platform/clock-client/solid';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { createSignal, onCleanup } from 'solid-js';
import { prepareGameUpdate } from './wall-offline-play';

export type UpdateState = 'idle' | 'updating' | 'failed';
const UPDATE_DEADLINE_MS = 15_000;

export function useGameUpdate() {
  const timers = useTimers();
  const env = useOptionalClientEnv();
  const [state, setState] = createSignal<UpdateState>('idle');
  let pending: AbortController | undefined;
  onCleanup(() => pending?.abort());

  const update = async (): Promise<void> => {
    if (pending) return;
    const attempt = new AbortController();
    pending = attempt;
    setState('updating');
    const timer = timers.setTimeout(() => {
      attempt.abort();
      pending = undefined;
      setState('failed');
    }, UPDATE_DEADLINE_MS);
    attempt.signal.addEventListener('abort', () => timers.clearTimeout(timer), {
      once: true,
    });
    try {
      const preparation = prepareGameUpdate(attempt.signal);
      const ready = preparation === null || (await preparation);
      if (attempt.signal.aborted) return;
      if (!ready) {
        setState('failed');
        return;
      }
      if (env !== undefined) env.hardReload('/');
      else reloadApp();
      setState('idle');
    } catch {
      if (!attempt.signal.aborted) setState('failed');
    } finally {
      attempt.abort();
      if (pending === attempt) pending = undefined;
    }
  };
  return { state, update };
}
