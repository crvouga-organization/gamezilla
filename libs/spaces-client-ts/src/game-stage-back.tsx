import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import {
  type Accessor,
  createEffect,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import {
  type ExitAction,
  type ExitPhase,
  type PlayBoard,
  type PlayOrigin,
  playNavigation,
  reconcileExit,
} from './play-navigation';
import { useHoldGameScreen } from './use-game-screen';
import { useModeVisit } from './use-mode-visit';

type Return = (origin: PlayOrigin, id: string) => void;
type Request = {
  phase: ExitPhase;
  id: string;
  action: ExitAction;
  done: Return;
};

function ExitDialog(props: {
  request: Request | null;
  board: PlayBoard;
  cancel: () => void;
  confirm: () => Promise<void>;
}) {
  const { t } = useLingui();
  // Preserve the selected wording during the dialog's closing animation.
  const [action] = createSignal<ExitAction | undefined>(
    (previous) => props.request?.action ?? previous
  );
  const visible = () =>
    props.request !== null && props.request.phase !== 'accepted';
  const draw = () => {
    const current = props.board;
    return 'draw' in current && current.draw;
  };
  const message = () => {
    if (action() === 'exit')
      return t`Minimize the space to keep the puzzle open.`;
    if (action() === 'abort')
      return t`The game ends with no result and no rating change.`;
    return draw()
      ? t`The round will end in a draw for all players.`
      : t`You lose this game.`;
  };
  return (
    <Change
      consequence="destructive"
      visible={visible()}
      onClose={props.cancel}
      title={
        action() === 'exit'
          ? t`Exit puzzle?`
          : action() === 'abort'
            ? t`Abort game and go back?`
            : t`Resign and go back?`
      }
      message={message()}
      submitLabel={
        action() === 'exit'
          ? t`Exit puzzle`
          : action() === 'abort'
            ? t`Abort game`
            : t`Resign game`
      }
      cancelLabel={t`Keep playing`}
      successTitle={action() === 'exit' ? t`Puzzle closed` : t`Game finished`}
      submitDataSet={{ testid: 'game-back-confirm' }}
      cancelDataSet={{ testid: 'game-back-stay' }}
      operation={props.confirm}
    />
  );
}

function useExitRequest(board: Accessor<PlayBoard>) {
  const visit = useModeVisit();
  const spec = () => playNavigation(visit.origin());
  const [request, setRequest] = createSignal<Request | null>(null);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const phase = () => request()?.phase ?? board().phase;
  const state = () => spec()[phase()];
  // A confirmed local exit can navigate synchronously before Solid publishes the cleared board.
  let returning = false;
  useHoldGameScreen(() => !returning && state().locked);

  const finish = (choice: Request) => {
    setRequest(null);
    returning = true;
    try {
      choice.done(spec().accepted.settled, choice.id);
    } finally {
      returning = false;
    }
  };
  // The final board and command acknowledgement can arrive in either order.
  createEffect(
    () => {
      const choice = request();
      if (!choice) return null;
      return reconcileExit(choice, board());
    },
    (change) => {
      if (change === 'discard') setRequest(null);
      else if (change) untrack(() => finish(change));
    }
  );

  const cancel = () => {
    if (state().back === 'cancel') setRequest(null);
  };
  const confirm = async () => {
    const choice = request();
    const current = board();
    if (
      choice?.phase !== 'confirming' ||
      current.phase !== 'playing' ||
      choice.id !== current.id ||
      choice.action !== current.action
    )
      return;
    if (current.action === 'exit') return finish(choice);
    const pending = { ...choice, phase: spec().confirming.confirm };
    setRequest(pending);
    try {
      const ok = await current.submit();
      if (!disposed && request() === pending)
        setRequest(
          ok === false ? null : { ...choice, phase: spec().submitting.success }
        );
    } catch (error) {
      if (!disposed && request() === pending)
        setRequest({ ...choice, phase: spec().submitting.failure });
      throw error;
    }
  };
  const Dialog = () => (
    <ExitDialog
      request={request()}
      board={board()}
      cancel={cancel}
      confirm={confirm}
    />
  );
  return {
    state,
    spec,
    cancel,
    setRequest,
    disposed: () => disposed,
    Dialog,
    exiting: () => request() !== null,
  };
}

export function usePlayTransitions(board: Accessor<PlayBoard>) {
  const exit = useExitRequest(board);
  const back = (done: Return, onMenu: () => void) => {
    const current = board();
    const next = exit.state().back;
    switch (next) {
      case 'stay':
        return;
      case 'cancel':
        return exit.cancel();
      case 'personal':
        if (current.phase === 'watching') current.leave();
        return;
      case 'stop':
        if (current.phase === 'searching') {
          void current
            .stop()
            .then(() => {
              if (
                !exit.disposed() &&
                board().phase === 'setup' &&
                exit.spec().searching.stopped === 'menu'
              )
                onMenu();
            })
            .catch(() => undefined);
        }
        return;
      case 'confirming':
        if (current.phase === 'playing')
          exit.setRequest({
            phase: next,
            id: current.id,
            action: current.action,
            done,
          });
        return;
      case 'menu':
      case 'setup':
        if (current.phase === 'finished') done(next, current.id);
        else onMenu();
        return;
    }
  };
  return {
    playing: () => exit.state().screen === 'play',
    back,
    Dialog: exit.Dialog,
    exiting: exit.exiting,
  };
}

export function usePlayNavigation(
  board: Accessor<PlayBoard>,
  actions: {
    menu: () => void;
    setupBack?: (() => void) | undefined;
    close?: (origin: PlayOrigin, id: string) => void;
  }
) {
  const visit = useModeVisit();
  const flow = usePlayTransitions(board);
  const done: Return = (origin, id) => {
    if (actions.close) actions.close(origin, id);
    else visit.dismiss(id);
    if (origin === 'menu') actions.menu();
  };
  return {
    playing: flow.playing,
    exiting: flow.exiting,
    Dialog: flow.Dialog,
    back: () => flow.back(done, actions.setupBack ?? actions.menu),
  };
}

export type PlayNavigation = ReturnType<typeof usePlayNavigation>;
