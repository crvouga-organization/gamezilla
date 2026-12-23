import { expect, test } from 'bun:test';
import {
  initialPlayState,
  launchPlay,
  type PlayBoard,
  type PlayEvent,
  type PlayState,
  playSpec,
  transition,
} from '@libs/spaces-client-ts/play-navigation';
import { playDiagram } from './play-navigation-diagram';

const setup = { phase: 'setup' } as const;
const search = {
  phase: 'searching',
  stop: () => Promise.resolve(),
} as const;
const playing = {
  phase: 'playing',
  id: 'first',
  action: 'abort',
  submit: () => Promise.resolve(true),
} as const;
const finished = { phase: 'finished', id: 'first' } as const;
const observe = (state: PlayState, board: PlayBoard) =>
  transition(state, { type: 'sync', board });
const back = (state: PlayState) => transition(state, { type: 'back' }).state;
const confirm = (state: PlayState) => transition(state, { type: 'confirm' });
const accept = (request: PlayState) =>
  transition(request, { type: 'success', request }).state;

const entry = launchPlay();
test('puzzles, completed games and acknowledged exits return to setup', () => {
  const live = observe(entry, playing).state;
  const ask = back(live);
  expect(back(ask)).toEqual(live);
  expect(transition(ask, { type: 'cancel' }).state).toEqual(live);
  expect(confirm(ask).effect).toBe('submit');
  const pending = confirm(ask).state;
  const accepted = accept(pending);
  expect(observe(accepted, playing).state).toBe(accepted);
  expect(observe(pending, finished).state).toBe(pending);
  const done = observe(accepted, finished);
  expect(done.state.value).toBe('setup');
  expect(done.effect).toBe('return');
  expect(back(observe(live, finished).state)).toEqual(done.state);
  const puzzle = observe(entry, {
    phase: 'playing',
    id: 'first',
    action: 'exit',
  }).state;
  expect(confirm(back(puzzle))).toEqual(done);
  expect(back(done.state).value).toBe('menu');
});

test('stopping a search returns to setup unless a game matched', () => {
  const searching = observe(entry, search).state;
  const stopping = back(searching);
  expect(transition(searching, { type: 'stop' }).state).toEqual(stopping);
  expect(stopping.hasTag('play')).toBe(false);
  expect(stopping.hasTag('setup')).toBe(true);
  expect(observe(stopping, setup).state).toBe(stopping);
  expect(observe(accept(stopping), setup).state.value).toBe('setup');
  for (const state of [stopping, accept(stopping)]) {
    const matched = observe(state, playing).state;
    expect(matched.value).toBe('playing');
    expect(
      transition(matched, { type: 'success', request: stopping }).state
    ).toBe(matched);
    expect(back(matched).value).toBe('confirming');
  }
});

test('fresh consent is required for a changed action, a retry, or a replacement round', () => {
  const ask = back(observe(launchPlay(), playing).state);
  const changed = observe(ask, { ...playing, action: 'resign' }).state;
  expect(confirm(changed).effect).toBeUndefined();
  const first = confirm(ask).state;
  const retry = transition(first, { type: 'failure', request: first }).state;
  expect(retry).toEqual(ask);
  const second = confirm(retry).state;
  expect(transition(second, { type: 'success', request: first }).state).toBe(
    second
  );
  expect(
    transition(first, { type: 'refused', request: first }).state.value
  ).toBe('playing');
  expect(
    observe(accept(first), { ...finished, id: 'other' }).effect
  ).toBeUndefined();
});

function checkRoundContext(state: PlayState) {
  const { id, action } = state.context;
  const submitting = state.matches('submitting') || state.matches('accepted');
  const live =
    submitting || state.matches('playing') || state.matches('confirming');
  expect(id !== null).toBe(live || state.matches('finished'));
  expect(action !== null).toBe(live);
  if (submitting) expect(action).not.toBe('exit');
}

test('every reachable state handles every input, and locked states reject screen changes', () => {
  const queue: PlayState[] = [initialPlayState];
  const seen = new Set<string>();
  const phases = new Set<string>();
  const boards: PlayBoard[] = [
    setup,
    search,
    playing,
    { ...playing, action: 'resign' },
    { phase: 'playing', id: 'p', action: 'exit' },
    finished,
    { phase: 'locked' },
    { phase: 'watching', leave: () => {} },
  ];
  for (const state of queue) {
    const key = JSON.stringify([state.value, state.context]);
    if (seen.has(key)) continue;
    seen.add(key);
    checkRoundContext(state);
    phases.add(
      typeof state.value === 'string'
        ? state.value
        : JSON.stringify(state.value)
    );
    const events: PlayEvent[] = [
      { type: 'configure' },
      { type: 'stop' },
      { type: 'back' },
      { type: 'cancel' },
      { type: 'confirm' },
      { type: 'success', request: state },
      { type: 'failure', request: state },
      { type: 'refused', request: state },
      ...boards.map((board) => ({ type: 'sync' as const, board })),
    ];
    for (const event of events) {
      const next = transition(state, event);
      queue.push(next.state);
      if (
        state.hasTag('locked') &&
        ['back', 'configure', 'stop'].includes(event.type)
      ) {
        expect(next.state.hasTag('locked')).toBe(true);
        expect(next.effect).toBeUndefined();
      }
    }
  }
  expect([...phases].sort()).toEqual(
    Object.keys(playSpec)
      .filter((phase) => phase !== 'returning')
      .sort()
  );
});

test('the generated review diagram includes every declared phase and its incoming path', () => {
  const diagram = playDiagram() + '\n';
  for (const phase of Object.keys(playSpec)) {
    expect(diagram).toContain(phase + '["');
    expect(diagram).toContain('| ' + phase + '\n');
  }
});

test('a new search cannot dismiss the previous round when stopped', () => {
  const live = observe(launchPlay(), playing).state;
  const searching = observe(live, search).state;
  expect(searching.context).toEqual({ id: null, action: null, ticket: null });
  const stopped = accept(back(searching));
  const done = observe(stopped, setup);
  expect(done).toMatchObject({
    effect: 'return',
    state: { value: 'setup' },
    id: null,
  });
  expect(done.state.context).toEqual(initialPlayState.context);
});

test('a delayed projection after acknowledgement cannot trap Back or a replacement search', () => {
  const entry = launchPlay();
  const pending = confirm(back(observe(entry, playing).state)).state;
  const acknowledged = observe(accept(pending), playing).state;
  expect(transition(acknowledged, { type: 'back' })).toMatchObject({
    effect: 'return',
    id: 'first',
  });
  const stopped = accept(back(observe(entry, search).state));
  const replacement = { ...search, ticket: 'second' };
  expect(observe(stopped, replacement).state.value).toBe('searching');
});

test('a stalled Stop or exit has a local escape without repeating the pending command', () => {
  const entry = launchPlay();
  const stopping = back(observe(entry, search).state);
  expect(transition(stopping, { type: 'back' }).effect).toBe('menu');
  const pending = confirm(back(observe(entry, playing).state)).state;
  const dismissed = back(pending);
  expect(dismissed.value).toBe('playing');
  expect(
    transition(dismissed, { type: 'success', request: pending }).state
  ).toBe(dismissed);
});

test('stopping a ticket never locks a replacement with the same clock', () => {
  const first = { ...search, ticket: 'first' };
  const second = { ...search, ticket: 'second' };
  const stopping = back(observe(launchPlay(), first).state);
  for (const pending of [stopping, accept(stopping)]) {
    expect(observe(pending, first).state).toBe(pending);
    const next = observe(pending, second).state;
    expect(next.value).toBe('searching');
    expect(next.context.ticket).toBe('second');
    expect(transition(next, { type: 'success', request: stopping }).state).toBe(
      next
    );
    expect(transition(next, { type: 'stop' }).effect).toBe('stop');
  }
});
