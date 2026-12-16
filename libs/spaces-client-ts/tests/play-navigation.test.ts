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
const search = { phase: 'searching', stop: async () => {} } as const;
const playing = {
  phase: 'playing',
  id: 'first',
  action: 'abort',
  submit: async () => true,
} as const;
const finished = { phase: 'finished', id: 'first' } as const;
const observe = (state: PlayState, board: PlayBoard) =>
  transition(state, { type: 'sync', board });
const back = (state: PlayState) => transition(state, { type: 'back' }).state;
const confirm = (state: PlayState) => transition(state, { type: 'confirm' });
const accept = (request: PlayState) =>
  transition(request, { type: 'success', request }).state;

for (const launch of ['quickPlay', 'configure'] as const) {
  const entry = launchPlay(launch);
  const origin = launch === 'quickPlay' ? 'menu' : 'setup';
  test(
    launch +
      ' returns to its origin for puzzles, completed games and acknowledged exits',
    () => {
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
      expect(done.state.phase).toBe(origin);
      expect(done.effect).toBe('return');
      expect(back(observe(live, finished).state)).toEqual(done.state);
      const puzzle = observe(entry, {
        phase: 'playing',
        id: 'first',
        action: 'exit',
      }).state;
      expect(confirm(back(puzzle))).toEqual(done);
      expect(back(done.state).phase).toBe('menu');
    }
  );

  test(
    launch + ' waits for stop and never leaves a newly matched board',
    () => {
      const searching = observe(entry, search).state;
      const stopping = back(searching);
      expect(transition(searching, { type: 'stop' }).state).toEqual(stopping);
      expect(observe(stopping, setup).state).toBe(stopping);
      expect(observe(accept(stopping), setup).state.phase).toBe(origin);
      for (const state of [stopping, accept(stopping)]) {
        const matched = observe(state, playing).state;
        expect(matched.phase).toBe('playing');
        expect(
          transition(matched, { type: 'success', request: stopping }).state
        ).toBe(matched);
        expect(back(matched).phase).toBe('confirming');
      }
    }
  );
}

test('fresh consent is required for a changed action, a retry, or a replacement round', () => {
  const ask = back(observe(launchPlay('quickPlay'), playing).state);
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
    transition(first, { type: 'refused', request: first }).state.phase
  ).toBe('playing');
  expect(
    observe(accept(first), { ...finished, id: 'other' }).effect
  ).toBeUndefined();
});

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
    const key = JSON.stringify(state);
    if (seen.has(key)) continue;
    seen.add(key);
    phases.add(state.phase);
    const events: PlayEvent[] = [
      { type: 'configure' },
      { type: 'quickPlay' },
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
        playSpec[state.phase].tags.includes('locked') &&
        ['back', 'configure', 'quickPlay', 'stop'].includes(event.type)
      ) {
        expect(playSpec[next.state.phase].tags.includes('locked')).toBe(true);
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
