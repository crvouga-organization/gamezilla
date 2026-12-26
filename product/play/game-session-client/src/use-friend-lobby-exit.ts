import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { FrameConfirm } from './game-frame-shell';
import type { GameSessionScreenModel } from './use-game-session-screen';

type LobbyModel = Pick<
  GameSessionScreenModel,
  'current' | 'attempt' | 'back' | 'canCancel' | 'dismiss' | 'choose'
>;

function useLobbyCancellation(model: LobbyModel, dialog: FrameConfirm) {
  const [pending, setPending] = createSignal<string | null>(null);
  let disposed = false;
  let sending = false;
  onCleanup(() => {
    disposed = true;
  });
  const lobby = () => {
    const game = model.current();
    return game?.mode === 'vs-human' &&
      game.status === 'configuring' &&
      !game.tournamentPairing
      ? game
      : null;
  };
  const cancel = async (id: string) => {
    const game = lobby();
    if (disposed || game?.id !== id || sending) return;
    sending = true;
    setPending(id);
    try {
      await model.attempt({
        operation: 'cancel',
        gameId: id,
        revision: game.revision,
      });
      if (disposed) return;
      const current = model.current();
      if (
        current &&
        (current.id !== id ||
          (current.status !== 'cancelled' && current.status !== 'configuring'))
      )
        return;
      dialog.close();
      model.dismiss(id);
      model.back();
    } finally {
      sending = false;
      if (!disposed) setPending(null);
    }
  };
  return { lobby, pending, cancel };
}

export function useFriendLobbyExit(model: LobbyModel, dialog: FrameConfirm) {
  const { lobby, pending, cancel } = useLobbyCancellation(model, dialog);
  let asked: string | null = null;
  const confirm: FrameConfirm = {
    ...dialog,
    ask(operation) {
      asked = operation === 'cancel' ? (lobby()?.id ?? null) : null;
      dialog.ask(operation);
    },
  };
  createEffect(
    () => [lobby()?.id, pending(), dialog.asked()] as const,
    ([id, inFlight, request]) => {
      if (
        request?.operation === 'cancel' &&
        asked !== null &&
        id !== asked &&
        inFlight !== asked
      )
        dialog.close();
    }
  );

  return {
    confirm,
    choose: (input: Parameters<LobbyModel['choose']>[0]) =>
      input.operation === 'cancel' && asked !== null
        ? cancel(asked)
        : model.choose(input),
    back: () => {
      const game = lobby();
      if (!game || !model.canCancel()) return false;
      void cancel(game.id).catch(() => undefined);
      return true;
    },
    leaving: () =>
      pending() !== null &&
      model.current()?.status === 'cancelled' &&
      model.current()?.id === pending(),
  };
}
