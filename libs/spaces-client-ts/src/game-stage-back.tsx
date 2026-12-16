import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import {
  type ExitAction,
  type PlayBoard,
  type PlayEvent,
  type PlayOrigin,
  type PlayState,
  playSpec,
  type Step,
  transition,
} from './play-navigation';
import { useHoldGameScreen } from './use-game-screen';
import { useModeVisit } from './use-mode-visit';

type Return = (origin: PlayOrigin, id: string) => void;
type Destinations = { done: Return; menu: () => void };
type Pending = Destinations & { state: PlayState };

function ExitDialog(props: {
  state: PlayState;
  board: PlayBoard;
  cancel: () => void;
  confirm: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [action] = createSignal<ExitAction | undefined>((previous) =>
    'action' in props.state ? props.state.action : previous
  );
  const visible = () => playSpec[props.state.phase].tags.includes('dialog');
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

function useObservedBoard(board: Accessor<PlayBoard>) {
  const visit = useModeVisit();
  return createMemo<PlayState>((previous) => {
    const entry = visit.entry();
    const start =
      previous && 'origin' in previous && previous.origin === entry.origin
        ? previous
        : entry;
    return transition(start, { type: 'sync', board: board() }).state;
  });
}

function useNavigationState(board: Accessor<PlayBoard>) {
  const [pending, setPending] = createSignal<Pending | null>(null);
  const observed = useObservedBoard(board);
  const read = (): Step => {
    const command = pending();
    return command
      ? transition(command.state, { type: 'sync', board: board() })
      : { state: observed() };
  };
  const state = () => read().state;
  const view = () => playSpec[state().phase];
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  let returning = false;
  useHoldGameScreen(() => !returning && view().tags.includes('locked'));

  const finish = (
    step: Extract<Step, { effect: 'return' }>,
    routes: Destinations
  ) => {
    setPending(null);
    returning = true;
    try {
      if (step.id !== null) routes.done(step.state.phase, step.id);
      else if (step.state.phase === 'menu') routes.menu();
    } finally {
      returning = false;
    }
  };
  createEffect(
    () => {
      const command = pending();
      if (!command) return null;
      const step = read();
      return step.state === command.state ? null : { command, step };
    },
    (change) =>
      untrack(() => {
        if (!change || pending() !== change.command) return;
        if (change.step.effect === 'return')
          finish(change.step, change.command);
        else setPending(null);
      })
  );

  const settle = (
    command: Pending,
    type: 'success' | 'failure' | 'refused'
  ) => {
    if (disposed || pending() !== command) return;
    const current = state();
    const step = transition(current, { type, request: command.state });
    if (step.state !== current) setPending({ ...command, state: step.state });
  };
  return { state, view, pending, setPending, finish, settle };
}

type NavigationState = ReturnType<typeof useNavigationState>;

async function runCommand(
  nav: NavigationState,
  command: Pending,
  run: () => Promise<boolean | void>
) {
  try {
    const result = await run();
    nav.settle(command, result === false ? 'refused' : 'success');
  } catch (error) {
    nav.settle(command, 'failure');
    throw error;
  }
}

function eventHandler(nav: NavigationState, board: Accessor<PlayBoard>) {
  const send = (
    event: PlayEvent,
    routes: Destinations | null = nav.pending()
  ) => {
    if (!routes) return;
    const from = nav.state();
    const step = transition(from, event);
    if (step.state === from) return;
    const current = board();
    return applyStep(nav, step, routes, current);
  };
  return send;
}

function applyStep(
  nav: NavigationState,
  step: Step,
  routes: Destinations,
  current: PlayBoard
) {
  const command = { ...routes, state: step.state };
  switch (step.effect) {
    case 'menu':
      return routes.menu();
    case 'personal':
      if (current.phase === 'watching') current.leave();
      return;
    case 'return':
      return nav.finish(step, routes);
    case 'stop':
      if (current.phase === 'searching') {
        nav.setPending(command);
        return runCommand(nav, command, current.stop);
      }
      return;
    case 'submit':
      if ('submit' in current) {
        nav.setPending(command);
        return runCommand(nav, command, current.submit);
      }
      return;
    default:
      nav.setPending(
        playSpec[step.state.phase].tags.includes('dialog') ? command : null
      );
      return;
  }
}

export function usePlayTransitions(board: Accessor<PlayBoard>) {
  const nav = useNavigationState(board);
  const send = eventHandler(nav, board);
  const Dialog = () => (
    <ExitDialog
      state={nav.state()}
      board={board()}
      cancel={() => void send({ type: 'cancel' })}
      confirm={async () => {
        await send({ type: 'confirm' });
      }}
    />
  );
  return {
    playing: () => nav.view().tags.includes('play'),
    back: (done: Return, menu: () => void) => {
      void send({ type: 'back' }, { done, menu })?.catch(() => undefined);
    },
    stop: async (done: Return, menu: () => void) => {
      await send({ type: 'stop' }, { done, menu });
    },
    Dialog,
    exiting: () => nav.pending() !== null,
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
    stop: () => flow.stop(done, actions.menu),
    back: () => flow.back(done, actions.setupBack ?? actions.menu),
  };
}

export type PlayNavigation = ReturnType<typeof usePlayNavigation>;
