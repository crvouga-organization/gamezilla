import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SimulationPresentation } from '@product/game-session-client/simulation-presentation-session';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import { connectRaceCourt } from './race-court';
import { raceGame } from './reference-race-game';

function snapshot(epoch: string, paused: boolean, tick = 2) {
  return SimulationStateChanged({
    version: 1,
    epoch,
    revision: tick - 1,
    tick,
    paused,
    state: raceGame.registration.rules.initial(),
    acknowledged: {},
  });
}

test('a paused court stops requesting frames and a signal wakes it back to play', () => {
  const time = createHarnessClock();
  let view: SimulationPresentation = {
    position: null,
    paused: true,
    stale: true,
  };
  const { connection, listeners, frameRequests } = connectRaceCourt(time, {
    generation: () => 'race:1',
    isReady: () => true,
    changed: (next) => {
      view = next;
    },
  });
  try {
    connection.refresh();
    listeners.receive(snapshot('race:1', true));
    time.clock.advance(20);
    expect(view).toEqual({
      position: raceGame.registration.rules.initial(),
      paused: true,
      stale: false,
    });
    const pausedRequests = frameRequests();
    time.clock.advance(200);
    expect(frameRequests()).toBe(pausedRequests);
    expect(view).toEqual({
      position: raceGame.registration.rules.initial(),
      paused: true,
      stale: false,
    });
    listeners.receive(snapshot('race:1', false, 3));
    expect(frameRequests()).toBeGreaterThan(pausedRequests);
    time.clock.advance(20);
    expect(view.paused).toBe(false);
    const runningRequests = frameRequests();
    time.clock.advance(40);
    expect(frameRequests()).toBeGreaterThan(runningRequests);
  } finally {
    connection.dispose();
  }
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('room and input wakes present a paused court once without restarting the loop', () => {
  const time = createHarnessClock();
  let view: SimulationPresentation = {
    position: null,
    paused: true,
    stale: true,
  };
  const { connection, listeners, frameRequests } = connectRaceCourt(time, {
    generation: () => 'race:1',
    isReady: () => true,
    changed: (next) => {
      view = next;
    },
  });
  try {
    connection.refresh();
    listeners.receive(snapshot('race:1', true));
    time.clock.advance(20);
    const settled = frameRequests();
    listeners.roomChanged();
    expect(frameRequests()).toBe(settled + 1);
    time.clock.advance(20);
    expect(frameRequests()).toBe(settled + 1);
    expect(view.paused).toBe(true);
    expect(connection.replica.control('white', 1)).toBe(false);
    expect(frameRequests()).toBe(settled + 2);
    time.clock.advance(20);
    expect(frameRequests()).toBe(settled + 2);
    expect(view.paused).toBe(true);
  } finally {
    connection.dispose();
  }
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('a watched running court keeps requesting frames for interpolation', () => {
  const time = createHarnessClock();
  let view: SimulationPresentation = {
    position: null,
    paused: true,
    stale: true,
  };
  const { connection, listeners, frameRequests } = connectRaceCourt(time, {
    generation: () => 'race:1',
    isReady: () => true,
    watching: () => true,
    changed: (next) => {
      view = next;
    },
  });
  try {
    connection.refresh();
    listeners.receive(snapshot('race:1', false));
    time.clock.advance(20);
    expect(view.stale).toBe(false);
    expect(view.paused).toBe(false);
    const first = frameRequests();
    time.clock.advance(40);
    expect(frameRequests()).toBeGreaterThan(first);
  } finally {
    connection.dispose();
  }
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('a paused snapshot expires once after silence and a new snapshot resets the deadline', () => {
  const time = createHarnessClock();
  const changes: boolean[] = [];
  const { connection, listeners, frameRequests } = connectRaceCourt(time, {
    generation: () => 'race:1',
    isReady: () => true,
    changed: (view) => changes.push(view.stale),
  });
  try {
    listeners.receive(snapshot('race:1', true));
    time.clock.advance(750);
    listeners.receive(snapshot('race:1', true, 3));
    time.clock.advance(990);
    expect(changes.at(-1)).toBe(false);
    const before = frameRequests();
    time.clock.advance(20);
    time.clock.advance(20);
    expect(changes.at(-1)).toBe(true);
    expect(frameRequests()).toBe(before + 1);
    expect(time.clock.pendingOneShotCount()).toBe(0);
  } finally {
    connection.dispose();
  }
});

test.each(['late', 'stalled'])(
  'a %s simulation actor cannot strand a paused snapshot while the display sleeps',
  async (mode) => {
    const time = createHarnessClock();
    const simulation = present(
      raceGame.registration.simulation,
      'race simulation'
    );
    const uninstall = installActorHost((name) => {
      const [caller, worker] = localPorts();
      actorEntry(simulationActor(name, simulation))(
        worker,
        time.clock,
        time.timers
      );
      return caller;
    });
    const accepted = Promise.withResolvers<void>();
    const changes: SimulationPresentation[] = [];
    const { connection, listeners, frameRequests } = connectRaceCourt(time, {
      gameId: raceGame.registration.rules.id,
      generation: () => 'race:1',
      isReady: () => true,
      accepted: () => accepted.resolve(),
      changed: (view) => changes.push(view),
    });
    try {
      listeners.receive(snapshot('race:1', true));
      time.clock.advance(100);
      expect(changes.at(-1)?.stale).toBe(true);
      const before = frameRequests();
      if (mode === 'late') await accepted.promise;
      else time.clock.advance(450);
      time.clock.advance(20);
      expect(frameRequests()).toBeGreaterThan(before);
      expect(changes.at(-1)).toEqual({
        position: raceGame.registration.rules.initial(),
        stale: false,
        paused: true,
      });
    } finally {
      connection.dispose();
      uninstall();
    }
    expect(time.clock.pendingOneShotCount()).toBe(0);
  }
);
