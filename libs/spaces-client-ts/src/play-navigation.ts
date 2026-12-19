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
  | {
      phase: 'searching';
      ticket?: string | undefined;
      stop: () => Promise<void>;
    }
  | { phase: 'watching'; leave: () => void }
  | { phase: 'locked' }
  | { phase: 'finished'; id: string }
  | { phase: 'playing'; id: string; action: 'exit' }
  | {
      phase: 'playing';
      id: string;
      action: 'abort' | 'resign';
      draw?: boolean;
      resignMessage?: string | undefined;
      submit: () => Promise<boolean | void>;
    };

export type Launch = 'quickPlay' | 'configure';
export type PlayEvent =
  | { type: Launch | 'back' | 'cancel' | 'confirm' | 'stop' }
  | { type: 'sync'; board: PlayBoard }
  | { type: 'success' | 'failure' | 'refused'; request: PlayState };

export type Step =
  | { state: PlayState; effect?: 'menu' | 'personal' | 'stop' | 'submit' }
  | {
      state: PlayState;
      destination: PlayOrigin;
      effect: 'return';
      id: string | null;
    };

type Context = {
  origin: PlayOrigin;
  id: string | null;
  action: ExitAction | null;
  ticket: string | null;
};
function initialContext(): Context {
  const { origin, id, action } = chart.context;
  if (origin !== 'setup' && origin !== 'menu')
    throw new Error('Invalid play origin');
  return { origin, id, action, ticket: null };
}
const context = initialContext();
export const playSpec = chart.states;
export const playMachine = createMachine({ ...chart, context }).provide({
  guards: {
    localExit: ({ context }) => context.action === 'exit',
    startedFromMenu: ({ context }) => context.origin === 'menu',
    sameTicket: ({ context, event }) =>
      context.ticket === (event['ticket'] ?? null),
    sameRound: ({ context, event }) => context.id === event['id'],
    sameChoice: ({ context, event }) =>
      context.id === event['id'] && context.action === event['action'],
  },
  actions: {
    fromMenu: assign({ origin: 'menu' }),
    reset: assign(context),
    clearRound: assign({ id: null, action: null, ticket: null }),
    rememberSearch: assign(({ event }) => ({
      id: null,
      action: null,
      ticket: event['ticket'] ?? null,
    })),
    rememberRound: assign(({ event }) => ({
      ticket: null,
      id: event['id'],
      action: event['action'] ?? null,
    })),
  },
});

export const [initialPlayState] = initialTransition(playMachine);
export type PlayState = typeof initialPlayState;

export function transition(state: PlayState, event: PlayEvent): Step {
  if ('request' in event && event.request !== state) return { state };
  const input =
    event.type === 'sync'
      ? { type: 'board.' + event.board.phase, ...event.board }
      : { type: event.type };
  const [next, actions] = advance(playMachine, state, input);
  if (actions.length > 1)
    throw new Error('Expected a single navigation effect');
  return readEffect(state, next, actions[0]?.type);
}

function readEffect(
  state: PlayState,
  result: PlayState,
  effect: string | undefined
): Step {
  if (effect === undefined) return { state: result };
  if (
    effect === 'return' &&
    (result.value === 'setup' || result.value === 'menu')
  )
    return {
      state: result,
      effect,
      destination: result.value,
      id: state.context.id,
    };
  if (
    effect === 'menu' ||
    effect === 'personal' ||
    effect === 'stop' ||
    effect === 'submit'
  )
    return { state: result, effect };
  throw new Error('Unexpected play effect ' + effect);
}

export function launchPlay(type: Launch): PlayState {
  return transition(initialPlayState, { type }).state;
}
