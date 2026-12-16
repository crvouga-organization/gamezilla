export type PlayOrigin = 'menu' | 'setup';
export type ExitAction = 'abort' | 'resign' | 'exit';

// Only the adapter knows about game commands. Never save a command in state.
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

type Target =
  | Exclude<PlayState['phase'], 'locked' | 'watching' | 'finished'>
  | 'return'
  | 'personal'
  | 'hold'
  | 'follow';
type Rule = {
  screen: 'menu' | 'setup' | 'play';
  locked: boolean;
  dialog?: true;
  on: Partial<Record<Exclude<PlayEvent['type'], 'sync'> | 'exit', Target>>;
  sync: Record<PlayBoard['phase'], 'hold' | 'follow' | 'return'> | 'ignore';
};
const play = { screen: 'play', locked: false } as const;
const active = { screen: 'play', locked: true } as const;

const followBoard = {
  setup: 'follow',
  searching: 'follow',
  watching: 'follow',
  locked: 'follow',
  playing: 'follow',
  finished: 'follow',
} as const;

// Missing commands are ignored. By default a new board replaces the current
// state. Only these sync overrides can keep a request alive across updates.
// Minimize/restore affect the space window only and send no game event.
export const playSpec = {
  menu: {
    screen: 'menu',
    locked: false,
    on: { quickPlay: 'launching', configure: 'setup' },
    sync: 'ignore',
  },
  launching: {
    screen: 'setup',
    locked: false,
    on: { back: 'menu' },
    sync: { ...followBoard, setup: 'hold' },
  },
  setup: {
    screen: 'setup',
    locked: false,
    on: { back: 'menu' },
    sync: followBoard,
  },
  searching: {
    ...play,
    on: { back: 'stopping', stop: 'stopping' },
    sync: followBoard,
  },
  stopping: {
    ...active,
    on: { success: 'stopped', failure: 'searching' },
    sync: { ...followBoard, searching: 'hold', setup: 'hold' },
  },
  stopped: {
    ...active,
    on: {},
    sync: { ...followBoard, searching: 'hold', setup: 'return' },
  },
  watching: { ...play, on: { back: 'personal' }, sync: followBoard },
  locked: { ...active, on: {}, sync: followBoard },
  playing: { ...active, on: { back: 'confirming' }, sync: followBoard },
  confirming: {
    ...active,
    dialog: true,
    on: {
      back: 'playing',
      cancel: 'playing',
      confirm: 'submitting',
      exit: 'return',
    },
    sync: { ...followBoard, playing: 'hold' },
  },
  submitting: {
    ...active,
    dialog: true,
    on: { success: 'accepted', failure: 'confirming', refused: 'playing' },
    sync: {
      ...followBoard,
      playing: 'hold',
      finished: 'hold',
      setup: 'hold',
      locked: 'hold',
    },
  },
  accepted: {
    ...active,
    on: {},
    sync: {
      ...followBoard,
      playing: 'hold',
      locked: 'hold',
      finished: 'return',
      setup: 'return',
    },
  },
  finished: { ...play, on: { back: 'return' }, sync: followBoard },
} as const satisfies Record<PlayState['phase'], Rule>;

export type Step =
  | { state: PlayState; effect?: 'menu' | 'personal' | 'stop' | 'submit' }
  | {
      state: { phase: 'menu' } | { phase: 'setup'; origin: 'setup' };
      effect: 'return';
      id: string | null;
    };

function follow(origin: PlayOrigin, board: PlayBoard): PlayState {
  switch (board.phase) {
    case 'playing':
      return { phase: board.phase, origin, id: board.id, action: board.action };
    case 'finished':
      return { phase: board.phase, origin, id: board.id };
    case 'setup':
      return { phase: 'setup', origin: 'setup' };
    default:
      return { phase: board.phase, origin };
  }
}

// Scope server updates to the same round and consent to the exact action shown.
function target(state: PlayState, event: PlayEvent): Target {
  const rule: Rule = playSpec[state.phase];
  if (event.type === 'sync') {
    const board = event.board;
    if (rule.sync === 'ignore') return 'hold';
    if ('id' in state && 'id' in board && state.id !== board.id)
      return 'follow';
    if (
      state.phase === 'confirming' &&
      board.phase === 'playing' &&
      state.action !== board.action
    )
      return 'follow';
    return rule.sync[board.phase];
  }
  if ('request' in event && event.request !== state) return 'hold';
  const name =
    event.type === 'confirm' && 'action' in state && state.action === 'exit'
      ? 'exit'
      : event.type;
  return rule.on[name] ?? 'hold';
}

function returnToOrigin(state: PlayState): Step {
  if (state.phase === 'menu') return { state };
  return {
    state:
      state.origin === 'menu'
        ? { phase: 'menu' }
        : { phase: 'setup', origin: 'setup' },
    effect: 'return',
    id: 'id' in state ? state.id : null,
  };
}

export function transition(state: PlayState, event: PlayEvent): Step {
  const next = target(state, event);
  switch (next) {
    case 'hold':
      return { state };
    case 'launching':
      return { state: { phase: next, origin: 'menu' } };
    case 'setup':
      return { state: { phase: next, origin: 'setup' } };
    case 'menu':
    case 'personal':
      return { state: { phase: 'menu' }, effect: next };
    case 'follow':
      if (event.type === 'sync' && state.phase !== 'menu')
        return { state: follow(state.origin, event.board) };
      break;
    case 'return':
      return returnToOrigin(state);
    case 'stopping':
      if (state.phase === 'searching')
        return { state: { ...state, phase: next }, effect: 'stop' };
      break;
    case 'searching':
    case 'stopped':
      if (state.phase === 'stopping')
        return { state: { ...state, phase: next } };
      break;
    case 'playing':
    case 'confirming':
      if ('action' in state) return { state: { ...state, phase: next } };
      break;
    case 'submitting':
      if (state.phase === 'confirming' && state.action !== 'exit')
        return {
          state: { ...state, phase: next, action: state.action },
          effect: 'submit',
        };
      break;
    case 'accepted':
      if (state.phase === 'submitting')
        return { state: { ...state, phase: next } };
      break;
  }
  throw new Error(
    'Invalid play transition from ' + state.phase + ' to ' + next
  );
}

export function launchPlay(type: Launch): PlayEntry {
  const { state } = transition({ phase: 'menu' }, { type });
  if (state.phase === 'setup' || state.phase === 'launching') return state;
  throw new Error('Invalid play entry');
}
