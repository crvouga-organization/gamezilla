import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type { FramePhase } from './game-frame-view-types';

export function canCancelSetup(
  canCancel: boolean,
  expired: boolean,
  host: boolean
) {
  return canCancel || (expired && host);
}

type SetupReturn<T> = {
  phase: () => FramePhase;
  id: () => string | undefined;
  snapshot: () => T;
  started?: () => boolean;
  choose: (input: GameSessionInput) => Promise<void>;
  menu: (id: string | undefined, origin: 'local' | 'remote') => void;
};

type SetupSnapshot<T> = { id: string | undefined; value: T };

function useCancelledSetup<T>(source: SetupReturn<T>) {
  const [pending, setPending] = createSignal<SetupSnapshot<T> | null>(null);
  const setup = createMemo<SetupSnapshot<T> | null>((previous) => {
    const id = source.id();
    if (source.phase() === 'configuring')
      return { id, value: source.snapshot() };
    if (source.phase() !== 'cancelled' || source.started?.()) return null;
    return previous && previous.id === id ? previous : null;
  });
  const held = () => {
    const snapshot = setup();
    const request = pending();
    if (source.phase() === 'none') return request;
    if (source.phase() !== 'cancelled' || source.started?.()) return null;
    return request && request.id === source.id() ? request : snapshot;
  };
  createSteadyEffect(
    () => (pending() ? null : held()),
    (remote) => {
      if (!remote) return;
      untrack(() => source.menu(remote.id, 'remote'));
    }
  );
  return { held, setPending };
}

export function useSetupReturn<T>(source: SetupReturn<T>) {
  const { held, setPending } = useCancelledSetup(source);
  let sending = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const same = (id: string | undefined) =>
    source.id() === id && source.phase() === 'configuring';
  const matches = (id: string | undefined) => {
    const request = held();
    return same(id) || (request !== null && request.id === id);
  };
  const cancel = async (id: string | undefined) => {
    if (disposed || sending || !matches(id)) return;
    sending = true;
    try {
      if (same(id)) {
        setPending({ id, value: source.snapshot() });
        await source.choose({ operation: 'cancel' });
      }
      if (disposed || !matches(id)) return;
      source.menu(id, 'local');
    } catch (error) {
      if (!disposed && !held()) setPending(null);
      throw error;
    } finally {
      sending = false;
    }
  };
  return {
    held,
    cancel,
  };
}
