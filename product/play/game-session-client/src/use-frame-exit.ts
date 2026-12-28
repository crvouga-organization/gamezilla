import { createMemo } from 'solid-js';
import { useCloseGame } from './close-game-dialog';
import { useHostClosedNotice } from './host-closed-notice';
import { canCancelSetup, useSetupReturn } from './setup-return';
import type { GameSessionScreenModel } from './use-game-session-screen';

export function useFrameExit(props: {
  readonly model: GameSessionScreenModel;
  readonly onBackFromBoard: (personal: boolean) => void;
}) {
  const source = props.model;
  const tellHostClosed = useHostClosedNotice({
    game: source.current,
    me: source.myId,
  });
  const exit = useSetupReturn({
    phase: () => source.current()?.status ?? 'none',
    id: () => source.current()?.id,
    snapshot: source.current,
    started: () => source.current()?.startedAt != null,
    choose: source.choose,
    menu(id, origin) {
      if (origin === 'remote') {
        tellHostClosed();
        props.onBackFromBoard(false);
      } else source.back();
      if (id !== undefined) source.dismiss(id);
    },
  });
  const closing = useCloseGame({
    game: () => exit.held()?.value ?? source.current(),
    me: source.myId,
    close: exit.cancel,
  });
  const setupBack = (expired: boolean) => {
    const game = source.current();
    if (!game) return source.back();
    if (game.status !== 'configuring') return;
    if (!canCancelSetup(source.canCancel(), expired, source.canCreate()))
      return props.onBackFromBoard(true);
    if (expired) void exit.cancel(game.id).catch(() => undefined);
    else closing.leave(game);
  };
  const model = {
    ...source,
    current: createMemo(() => exit.held()?.value ?? source.current()),
  };
  return { ...exit, model, setupBack, CloseDialog: closing.Dialog };
}
