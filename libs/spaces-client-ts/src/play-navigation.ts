import {
  transition as advance,
  assign,
  createMachine,
  initialTransition,
} from 'xstate';
import chart from './play-navigation.machine.json';

export type PlayOrigin = 'menu' | 'setup';
export type ExitAction = 'abort' | 'resign' | 'exit';

export type PlayBoard =
  | { phase: 'setup' }
  | { phase: 'searching'; stop: () => Promise<void> }
  | { phase: 'watching'; leave: () => void }
  | { phase: 'locked' }
  | { phase: 'finished'; id: string }
  | { phase: 'playing'; id: string; action: 'exit' }
  | {
      phase: 'playing';
      id: string;
      action: 'abort' | 'resign';
      draw?: boolean;
      submit: () => Promise<boolean | void>;
    };

export type PlayEntry =
  | { phase: 'launching'; origin: 'menu' }
  | { phase: 'setup'; origin: 'setup' };
type Round = { origin: PlayOrigin; id: string };
export type PlayState =
  | { phase: 'menu' }
  | PlayEntry
  | {
      phase: 'searching' | 'stopping' | 'stopped' | 'watching' | 'locked';
      origin: PlayOrigin;
    }
  | (Round & { phase: 'finished' })
  | (Round & { phase: 'playing' | 'confirming'; action: ExitAction })
  | (Round & { phase: 'submitting' | 'accepted'; action: 'abort' | 'resign' });

export type Launch = 'quickPlay' | 'configure';
export type PlayEvent =
  | { type: Launch | 'back' | 'cancel' | 'confirm' | 'stop' }
  | { type: 'sync'; board: PlayBoard }
  | { type: 'success' | 'failure' | 'refused'; request: PlayState };

export type Step =
  | { state: PlayState; effect?: 'menu' | 'personal' | 'stop' | 'submit' }
  | {
      state: { phase: 'menu' } | { phase: 'setup'; origin: 'setup' };
      effect: 'return';
      id: string | null;
    };

type Context = { origin: string; id: string | null; action: ExitAction | null };
const context: Context = chart.context;
export const playSpec = chart.states;
export const playMachine = createMachine({ ...chart, context }).provide({
  guards: {
    localExit: ({ context }) => context.action === 'exit',
    startedFromMenu: ({ context }) => context.origin === 'menu',
    sameRound: ({ context, event }) => context.id === event['id'],
    sameChoice: ({ context, event }) =>
      context.id === event['id'] && context.action === event['action'],
  },
  actions: {
    fromMenu: assign({ origin: 'menu' }),
    fromSetup: assign({ origin: 'setup' }),
    rememberRound: assign(({ event }) => ({
      id: event['id'],
      action: event['action'] ?? null,
    })),
  },
});

function project(phase: unknown, { origin, id, action }: Context): PlayState {
  if (phase === 'menu') return { phase };
  if (origin !== 'setup' && origin !== 'menu')
    throw new Error('Missing play origin');
  if (phase === 'setup' && origin === 'setup') return { phase, origin };
  if (phase === 'launching' && origin === 'menu') return { phase, origin };
  if (isUnboundPhase(phase)) return { phase, origin };
  if (id === null) throw new Error('Missing play round');
  return projectRound(phase, { id, origin }, action);
}

function isUnboundPhase(
  phase: unknown
): phase is 'searching' | 'stopping' | 'stopped' | 'locked' | 'watching' {
  return (
    phase === 'searching' ||
    phase === 'stopping' ||
    phase === 'stopped' ||
    phase === 'locked' ||
    phase === 'watching'
  );
}

function projectRound(
  phase: unknown,
  round: Round,
  action: ExitAction | null
): PlayState {
  if (phase === 'finished') return { phase, ...round };
  if (action === null) throw new Error('Missing play action');
  if (phase === 'playing' || phase === 'confirming')
    return { phase, ...round, action };
  if ((phase === 'submitting' || phase === 'accepted') && action !== 'exit')
    return { phase, ...round, action };
  throw new Error('Invalid play snapshot ' + String(phase));
}

export function transition(state: PlayState, event: PlayEvent): Step {
  if ('request' in event && event.request !== state) return { state };
  const snapshot = playMachine.resolveState({
    value: state.phase,
    context: { ...context, ...state },
  });
  const input =
    event.type === 'sync'
      ? { type: 'board.' + event.board.phase, ...event.board }
      : { type: event.type };
  const [next, actions] = advance(playMachine, snapshot, input);
  if (next === snapshot) return { state };
  const result = project(next.value, next.context);
  return readEffect(state, result, actions[0]?.type);
}

function readEffect(
  state: PlayState,
  result: PlayState,
  effect: string | undefined
): Step {
  if (effect === undefined) return { state: result };
  if (
    effect === 'return' &&
    (result.phase === 'setup' || result.phase === 'menu')
  )
    return { state: result, effect, id: 'id' in state ? state.id : null };
  if (
    effect === 'menu' ||
    effect === 'personal' ||
    effect === 'stop' ||
    effect === 'submit'
  )
    return { state: result, effect };
  throw new Error('Unexpected play effect ' + effect);
}

const [initial] = initialTransition(playMachine);
export const initialPlayState = project(initial.value, initial.context);

export function launchPlay(type: Launch): PlayEntry {
  const { state } = transition(initialPlayState, { type });
  if (state.phase === 'setup' || state.phase === 'launching') return state;
  throw new Error('Invalid play entry');
}
