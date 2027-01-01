import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import {
  type ConfirmedSimulationFrame,
  ConfirmedSimulationProvider,
  createConfirmedSimulation,
  useConfirmedSimulation,
} from '@product/game-session-client/confirmed-simulation';
import { FrameBoardMount } from '@product/game-session-client/game-frame-play';
import { useRoomSimulation } from '@product/game-session-client/use-room-simulation';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { LocalFailureProviders, localFailure } from './reference-local-failure';

afterEach(cleanup);

function sample(tick: number, epoch = 'live:0', paused = false) {
  return SimulationStateChanged({
    version: 1,
    epoch,
    tick,
    state: 'court-' + tick,
    paused,
    revision: tick + 1,
    acknowledged: { white: 11 },
  });
}

const relayedInput = SimulationInputRelayed({
  version: 1,
  epoch: 'live:0',
  tick: 4,
  playerId: 'white',
  sequence: 12,
  value: 3,
  at: 3,
});

test('the optional observer is dormant without a board and exposes only confirmed public fields', () => {
  const seat = mock(() => ({
    id: 'live',
    owner: 'alice',
    side: 'white' as const,
  }));
  const stream = createConfirmedSimulation(seat);
  const accept = stream.accepting('live', 'alice');
  const seen: (ConfirmedSimulationFrame | null)[] = [];
  function Board() {
    useConfirmedSimulation((frame) => seen.push(frame));
    return null;
  }
  accept(sample(3));
  expect(stream.observing()).toBe(false);
  expect(seat).not.toHaveBeenCalled();
  const [following, setFollowing] = createSignal(false);
  const view = renderWithI18n(() => (
    <SessionState
      value={{
        get following() {
          return following();
        },
        readOnly: false,
        content: null,
      }}
    >
      <ConfirmedSimulationProvider source={stream.source}>
        <Board />
      </ConfirmedSimulationProvider>
    </SessionState>
  ));
  accept(relayedInput);
  accept(sample(6));
  accept(sample(6));
  accept(sample(7, 'live:0', true));
  accept(sample(9));
  accept(sample(1, 'live:1'));
  setFollowing(true);
  flush();
  accept(sample(2, 'live:1'));
  expect(stream.observing()).toBe(false);
  expect(seen).toEqual([
    { side: 'white', tick: 6, position: 'court-6', completed: false },
    null,
    { side: 'white', tick: 9, position: 'court-9', completed: false },
    null,
    { side: 'white', tick: 1, position: 'court-1', completed: false },
    null,
  ]);
  setFollowing(false);
  flush();
  accept(sample(4, 'live:1'));
  view.unmount();
  expect(seen.at(-1)).toBeNull();
  expect(stream.observing()).toBe(false);
});

async function race(opponent: 'local' | 'bot') {
  const rig = await localFailure(opponent);
  rig.storage.loadLiveState = async () => null;
  const read = () => GameSessionsAttr.from(rig.room.state.read()).current;
  const [current, setCurrent] = createSignal(read());
  const stop = rig.room.state.watch(() => setCurrent(read()));
  const [owner, setOwner] = createSignal('alice');
  const [allowed, setAllowed] = createSignal(true);
  const seen: (ConfirmedSimulationFrame | null)[] = [];
  function Board() {
    useConfirmedSimulation((frame) => seen.push(frame));
    return null;
  }
  const session = { Board, actions: () => [] };
  function Table() {
    const simulation = useRoomSimulation(current, owner, allowed);
    return (
      <FrameBoardMount
        board={{
          confirmed: () => simulation.confirmed,
          session: () => session,
          position: () => current()?.fen ?? '',
          interactive: () => false,
          orientation: () => 'white',
        }}
      />
    );
  }
  const view = renderWithI18n(() => (
    <LocalFailureProviders
      rig={rig}
      logger={createNoopLogger()}
      frame={createHarnessFrames(rig)}
    >
      <Table />
    </LocalFailureProviders>
  ));
  return {
    seen,
    current,
    setOwner,
    setAllowed,
    async advance(ms: number) {
      for (let t = 0; t < ms; t += 10) {
        for (let turn = 0; turn < 60; turn++) await Promise.resolve();
        rig.clock.advance(10);
        flush();
      }
    },
    close() {
      view.unmount();
      stop();
      rig.room.close();
    },
  };
}

test('a real offline CPU round ends with the committed position even without a terminal live snapshot', async () => {
  const run = await race('bot');
  try {
    await run.advance(1300);
    const result = run.current();
    if (!result?.execution) throw new Error('missing completed execution');
    expect(result.status).toBe('completed');
    expect(run.seen.length).toBeGreaterThan(10);
    expect(run.seen[0]?.side).toBe('white');
    expect(run.seen.at(-1)).toEqual({
      side: 'white',
      completed: true,
      tick: result.execution.tick,
      position: result.fen,
    });
    run.setOwner('carol');
    flush();
    expect(run.seen.at(-1)).toBeNull();
    run.setOwner('alice');
    flush();
    expect(run.seen.at(-1)).toBeNull();
  } finally {
    run.close();
  }
});

test('two paddles on the same device cannot identify a single owner', async () => {
  const run = await race('local');
  try {
    await run.advance(1300);
    expect(run.current()?.status).toBe('completed');
    expect(run.seen).toEqual([]);
  } finally {
    run.close();
  }
});

test('a player losing permission cannot retain a private copy of the finish', async () => {
  const run = await race('bot');
  try {
    await run.advance(400);
    expect(run.seen.at(-1)?.side).toBe('white');
    run.setAllowed(false);
    flush();
    expect(run.seen.at(-1)).toBeNull();
    const size = run.seen.length;
    await run.advance(900);
    expect(run.seen.length).toBe(size);
  } finally {
    run.close();
  }
});

test('changing the owner or game revokes the observation and ignores a stale connection', () => {
  const [seat, setSeat] = createSignal({
    id: 'live',
    owner: 'alice',
    side: 'white' as const,
  });
  const stream = createConfirmedSimulation(seat);
  const original = stream.accepting('live', 'alice');
  const seen: (ConfirmedSimulationFrame | null)[] = [];
  function Board() {
    useConfirmedSimulation((frame) => seen.push(frame));
    return null;
  }
  renderWithI18n(() => (
    <ConfirmedSimulationProvider source={stream.source}>
      <Board />
    </ConfirmedSimulationProvider>
  ));
  original(sample(4));
  expect(seen.at(-1)?.tick).toBe(4);
  setSeat({ ...seat(), owner: 'alex' });
  flush();
  original(sample(6));
  expect(seen.at(-1)).toBeNull();
  stream.accepting('live', 'alex')(sample(7));
  setSeat({ ...seat(), id: 'again' });
  flush();
  stream.accepting('live', 'alex')(sample(8));
  expect(seen.at(-1)).toBeNull();
  stream.accepting('again', 'alex')(sample(10));
  stream.reset();
  expect(seen.map((frame) => frame?.tick ?? null)).toEqual([
    4,
    null,
    7,
    null,
    10,
    null,
  ]);
});

test('a faulty practice observer cannot break delivery to other listeners or the authority', () => {
  const stream = createConfirmedSimulation(() => ({
    id: 'live',
    owner: 'alice',
    side: 'white',
  }));
  const accept = stream.accepting('live', 'alice');
  const seen: number[] = [];
  function Board() {
    useConfirmedSimulation(() => {
      throw new Error('bad optional practice');
    });
    useConfirmedSimulation((frame) => {
      if (frame) seen.push(frame.tick);
    });
    return null;
  }
  renderWithI18n(() => (
    <ConfirmedSimulationProvider source={stream.source}>
      <Board />
    </ConfirmedSimulationProvider>
  ));
  accept(sample(1));
  accept(sample(2));
  expect(seen).toEqual([1, 2]);
});
