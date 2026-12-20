import {
  transition as advance,
  assign,
  createMachine,
  initialTransition,
} from 'xstate';
import chart from './play-navigation.machine.json';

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

export type PlayEvent =
  | { type: 'configure' | 'back' | 'cancel' | 'confirm' | 'stop' }
  | { type: 'sync'; board: PlayBoard }
  | { type: 'success' | 'failure' | 'refused'; request: PlayState };

export type Step =
  | { state: PlayState; effect?: 'menu' | 'personal' | 'stop' | 'submit' }
  | {
      state: PlayState;
      effect: 'return';
      id: string | null;
    };

type Context = {
  id: string | null;
  action: ExitAction | null;
  ticket: string | null;
};
const context: Context = chart.context;
export const playSpec = chart.states;
export const playMachine = createMachine({ ...chart, context }).provide({
  guards: {
    localExit: ({ context }) => context.action === 'exit',
    sameTicket: ({ context, event }) =>
      context.ticket === (event['ticket'] ?? null),
    sameRound: ({ context, event }) => context.id === event['id'],
    sameChoice: ({ context, event }) =>
      context.id === event['id'] && context.action === event['action'],
  },
  actions: {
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
  if (effect === 'return' && result.value === 'setup')
    return {
      state: result,
      effect,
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

export function launchPlay(): PlayState {
  return transition(initialPlayState, { type: 'configure' }).state;
}
