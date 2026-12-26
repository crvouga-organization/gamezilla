import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { FrameConfirm } from './game-frame-shell';
import type { FramePhase } from './game-frame-view-types';

type SetupReturn<T> = {
  phase: () => FramePhase;
  id: () => string | undefined;
  snapshot: () => T;
  choose: (input: GameSessionInput) => Promise<void>;
  menu: (id: string | undefined) => void;
};

export function useSetupReturn<T>(
  source: SetupReturn<T>,
  dialog: FrameConfirm
) {
  const [pending, setPending] = createSignal<{
    id: string | undefined;
    value: T;
  } | null>(null);
  let sending = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const same = (id: string | undefined) =>
    source.id() === id && source.phase() === 'configuring';
  const held = () => {
    const request = pending();
    if (!request) return null;
    if (source.phase() === 'none') return request;
    return source.id() === request.id && source.phase() === 'cancelled'
      ? request
      : null;
  };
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
      dialog.close();
      source.menu(id);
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
    ...useSetupConfirmation(source, dialog, matches, cancel),
  };
}

function useSetupConfirmation<T>(
  source: SetupReturn<T>,
  dialog: FrameConfirm,
  matches: (id: string | undefined) => boolean,
  cancel: (id: string | undefined) => Promise<void>
) {
  let target: { id: string | undefined } | null = null;
  const confirm: FrameConfirm = {
    ...dialog,
    ask(operation) {
      target =
        operation === 'cancel' && source.phase() === 'configuring'
          ? { id: source.id() }
          : null;
      dialog.ask(operation);
    },
  };
  createEffect(
    () =>
      dialog.asked()?.operation === 'cancel' &&
      target !== null &&
      !matches(target.id),
    (stale) => {
      if (stale) dialog.close();
    }
  );
  const choose = (input: GameSessionInput) =>
    input.operation === 'cancel' && target
      ? cancel(target.id)
      : source.choose(input);
  return { confirm, choose };
}
