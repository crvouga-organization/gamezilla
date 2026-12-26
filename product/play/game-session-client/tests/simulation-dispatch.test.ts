import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  connectSimulationPresentation,
  type SimulationPresentation,
} from '@product/game-session-client/simulation-presentation-session';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { SimulationDispatch } from '@product/game-simulation-shared/simulation-dispatch';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { raceGame } from './reference-race-game';

function installSimulation() {
  const simulation = present(
    raceGame.registration.simulation,
    'test simulation'
  );
  let close = () => {};
  const uninstall = installActorHost((name) => {
    const [caller, worker] = localPorts();
    actorEntry(simulationActor(name, simulation))(worker);
    close = worker.close;
    return caller;
  });
  return { simulation, uninstall, close: () => close() };
}

const snapshot = (revision: number) =>
  SimulationStateChanged({
    version: 1,
    epoch: 'race',
    paused: false,
    revision,
    tick: revision,
    state: raceGame.registration.rules.initial(),
    acknowledged: {},
  });

test.each(['closed', 'stalled'])(
  'remote simulation predicts and sends synchronously, fences refresh and survives a %s actor',
  async (failure) => {
    const { simulation, uninstall, close } = installSimulation();
    const sent: number[] = [];
    let now = 0;
    let accepted = Promise.withResolvers<void>();
    const options = {
      simulation,
      gameId: raceGame.registration.rules.id,
      clock: { now: () => now },
      generation: () => 'race',
      isReady: () => true,
      watching: () => false,
      measure: () => {},
      accepted: () => accepted.resolve(),
      send: (message: Parameters<SimulationReplica['receive']>[0]) => {
        if (SubmitSimulationInput.is(message))
          sent.push(message.payload.sequence);
        return 'sent';
      },
    };
    const replica = new SimulationReplica({
      ...options,
      send: (message): string | null => dispatch.send(message),
    });
    const dispatch = new SimulationDispatch(options, replica);
    try {
      dispatch.receive(snapshot(1));
      dispatch.reset();
      dispatch.receive(snapshot(2));
      await accepted.promise;
      expect(replica.sample()).not.toBeNull();
      expect(replica.control('white', 8)).toBe(true);
      expect(sent).toEqual([1]);
      now = 17;
      expect(simulation.codec.encode(replica.sample())).toContain(
        '6:white:1:8'
      );
      now = 250;
      expect(replica.sample()).toBeNull();
      accepted = Promise.withResolvers<void>();
      dispatch.receive(snapshot(3));
      if (failure === 'closed') close();
      else {
        now += 501;
        dispatch.checkHealth();
      }
      await accepted.promise;
      expect(replica.sample()).not.toBeNull();
      expect(sent).toEqual([1]);
      dispatch.receive(snapshot(4));
      expect(replica.isStale()).toBe(false);
    } finally {
      dispatch.reset();
      uninstall();
    }
  }
);

function installTimedSimulation(canPresentPrediction = () => true) {
  const { clock, timers } = createHarnessClock();
  const base = present(raceGame.registration.simulation, 'race simulation');
  const simulation = {
    ...base,
    presentation: { ...base.presentation, canPresentPrediction },
  };
  let requests = 0;
  let starts = 0;
  let close = () => {};
  const uninstall = installActorHost((name) => {
    starts++;
    const [caller, worker] = localPorts();
    actorEntry(simulationActor(name, simulation))(worker, clock, timers);
    close = worker.close;
    return {
      ...caller,
      post(value, transfer) {
        if (envelope(value)?.kind === 'ask') requests++;
        caller.post(value, transfer);
      },
    };
  });
  return {
    clock,
    simulation,
    uninstall,
    requests: () => requests,
    starts: () => starts,
    close: () => close(),
  };
}

test('spectator playback advances and encodes in the actor with no render requests', async () => {
  const { clock, simulation, uninstall, requests } = installTimedSimulation();
  let accepted = Promise.withResolvers<void>();
  const options = {
    simulation: {
      ...simulation,
      codec: {
        ...simulation.codec,
        encode: () => {
          throw new Error('UI encoded a streamed position');
        },
      },
    },
    clock,
    gameId: raceGame.registration.rules.id,
    generation: () => 'race',
    watching: () => true,
    isReady: () => true,
    accepted: () => accepted.resolve(),
    measure: () => {},
    send: () => 'sent',
  };
  const replica = new SimulationReplica(options);
  const dispatch = new SimulationDispatch(options, replica);
  try {
    dispatch.receive(snapshot(1));
    await accepted.promise;
    clock.advance(50);
    accepted = Promise.withResolvers<void>();
    dispatch.receive(snapshot(10));
    await accepted.promise;
    const position = dispatch.samplePosition();
    const tick = present(replica.sampledTick(), 'first spectator tick');
    expect(clock.nextDueAt()).not.toBeNull();
    clock.advance(17);
    await Promise.resolve();
    expect(dispatch.samplePosition()).toBe(position);
    expect(replica.sampledTick()).toBeGreaterThan(tick);
    for (let i = 0; i < 120; i++) dispatch.samplePosition();
    expect(requests()).toBe(2);
    dispatch.setVisible(false);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(clock.nextDueAt()).toBeNull();
    expect(requests()).toBe(3);
  } finally {
    dispatch.reset();
    uninstall();
  }
  expect(clock.nextDueAt()).toBeNull();
});

async function deliver() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

type PlayerPorts = Pick<
  Parameters<typeof connectSimulationPresentation>[0],
  | 'frames'
  | 'visibility'
  | 'subscribeSignal'
  | 'subscribeRoom'
  | 'changed'
  | 'measure'
  | 'send'
>;

function playerPorts(clock: ReturnType<typeof createHarnessClock>['clock']) {
  type Signal = Parameters<SimulationReplica['receive']>[0];
  const sent: number[] = [];
  let received: (message: Signal) => void = () => {};
  let draw: (at: number) => void = () => {};
  let visible = true;
  let changed = () => {};
  let position: SimulationPresentation | undefined;
  const ports: PlayerPorts = {
    frames: {
      request: (callback) => {
        draw = callback;
        return 1;
      },
      cancel: () => {},
    },
    visibility: {
      isVisible: () => visible,
      subscribe: (callback) => {
        changed = callback;
        return () => {};
      },
    },
    subscribeSignal: (receive) => {
      received = receive;
      return () => {};
    },
    subscribeRoom: () => () => {},
    changed: (view) => {
      position = view;
    },
    measure: () => {},
    send: (message) => {
      if (SubmitSimulationInput.is(message))
        sent.push(message.payload.sequence);
      return 'sent';
    },
  };
  return {
    ports,
    sent,
    receive: (message: Signal) => received(message),
    show: (shown: boolean) => {
      visible = shown;
      changed();
    },
    read: () => {
      draw(clock.now());
      return present(position, 'presented view');
    },
  };
}

function playerCourt(onDevice = false, canPresentPrediction = () => true) {
  const host = installTimedSimulation(canPresentPrediction);
  const { simulation, clock } = host;
  const { ports, ...controls } = playerPorts(clock);
  let encoded = 0;
  let steps = 0;
  const connection = connectSimulationPresentation({
    gameId: raceGame.registration.rules.id,
    simulation: {
      ...simulation,
      step: (...args) => {
        steps++;
        return simulation.step(...args);
      },
      codec: {
        ...simulation.codec,
        encode: (state) => {
          encoded++;
          return simulation.codec.encode(state);
        },
      },
    },
    clock,
    onDevice,
    generation: () => 'race',
    watching: () => false,
    isReady: () => true,
    ...ports,
  });
  return {
    ...host,
    ...controls,
    replica: connection.replica,
    refresh: connection.refresh,
    work: () => ({ steps, encoded }),
    stop: () => {
      connection.dispose();
      host.uninstall();
    },
  };
}

test.each([true, false])(
  'player frames stream without render asks or UI prediction, onDevice=%s',
  async (onDevice) => {
    const court = playerCourt(onDevice);
    try {
      court.receive(snapshot(1));
      await deliver();
      const initial = court.read();
      expect(court.replica.sampledTick()).toBe(onDevice ? 1 : 4);
      court.clock.advance(17);
      await deliver();
      const next = court.read();
      expect(next.position).not.toBe(initial.position);
      for (let i = 0; i < 120; i++) expect(court.read()).toBe(next);
      expect(court.requests()).toBe(1);
      court.receive(
        SimulationInputRelayed({
          version: 1,
          epoch: 'race',
          playerId: 'black',
          tick: 2,
          sequence: 1,
          value: 9,
          at: 1,
        })
      );
      await deliver();
      expect(court.read().position).toContain('2:black:1:9');
      court.receive(
        SimulationStateChanged({ ...snapshot(2).payload, paused: true })
      );
      await deliver();
      expect(court.read()).toEqual({
        position: snapshot(2).payload.state,
        stale: false,
        paused: true,
      });
      expect(court.clock.nextDueAt()).toBeNull();
      expect(court.replica.control('white', 8)).toBe(false);
      court.receive(snapshot(1));
      await deliver();
      expect(court.read().paused).toBe(true);
      court.receive(snapshot(3));
      await deliver();
      expect(court.read().paused).toBe(false);
      court.show(false);
      await deliver();
      expect(court.clock.nextDueAt()).toBeNull();
      court.receive(snapshot(4));
      await deliver();
      expect(court.clock.nextDueAt()).toBeNull();
      court.show(true);
      expect(court.read().stale).toBe(true);
      court.receive(snapshot(5));
      await deliver();
      expect(court.read().stale).toBe(false);
      expect(court.work()).toEqual({ steps: 0, encoded: 0 });
    } finally {
      court.stop();
    }
    expect(court.clock.nextDueAt()).toBeNull();
  }
);

test('a queued player frame cannot hide a local change, regress its tick or replay the send on failure', async () => {
  const court = playerCourt();
  try {
    court.receive(snapshot(1));
    await deliver();
    court.read();
    expect(court.replica.control('white', 8)).toBe(true);
    expect(court.sent).toEqual([1]);
    court.clock.advance(17);
    const preview = court.read();
    expect(preview.position).toContain('5:white:1:8');
    const tick = present(court.replica.sampledTick(), 'local tick');
    await deliver();
    expect(court.read().position).toContain('5:white:1:8');
    expect(court.replica.sampledTick()).toBeGreaterThanOrEqual(tick);
    const localWork = court.work();
    court.clock.advance(17);
    await deliver();
    expect(court.read().position).toContain('5:white:1:8');
    expect(court.work()).toEqual(localWork);
    court.receive(snapshot(2));
    court.close();
    await deliver();
    expect(court.read().position).toContain('5:white:1:8');
    expect(court.sent).toEqual([1, 2]);
    expect(court.work().steps).toBeGreaterThan(localWork.steps);
    court.clock.advance(1001);
    expect(court.read().stale).toBe(true);
  } finally {
    court.stop();
  }
});

test('a withheld prediction stays on the confirmed court without forcing a local preview', async () => {
  let allowed = false;
  const court = playerCourt(false, () => allowed);
  try {
    court.receive(snapshot(1));
    await deliver();
    const confirmed = court.read();
    expect(court.replica.control('white', 8)).toBe(true);
    await deliver();
    court.clock.advance(17);
    await deliver();
    expect(court.read()).toBe(confirmed);
    expect(court.replica.sampledTick()).toBe(1);
    allowed = true;
    court.clock.advance(17);
    await deliver();
    const running = court.read();
    expect(running.position).toContain('5:white:1:8');
    const tick = present(court.replica.sampledTick(), 'running tick');
    allowed = false;
    court.clock.advance(17);
    await deliver();
    expect(court.read()).toBe(running);
    expect(court.replica.sampledTick()).toBe(tick);
    allowed = true;
    court.clock.advance(17);
    await deliver();
    expect(court.read()).not.toBe(running);
    expect(court.replica.sampledTick()).toBeGreaterThan(tick);
    expect(court.work()).toEqual({ steps: 0, encoded: 0 });
  } finally {
    court.stop();
  }
});

test('the first snapshot and actor cold start overlap without submitting speculative work', async () => {
  const court = playerCourt();
  try {
    court.refresh();
    await deliver();
    expect(court.starts()).toBe(1);
    expect(court.requests()).toBe(0);
    court.receive(snapshot(1));
    await deliver();
    expect(court.starts()).toBe(1);
    expect(court.requests()).toBe(1);
    expect(court.read().position).not.toBeNull();
    expect(court.work()).toEqual({ steps: 0, encoded: 0 });
  } finally {
    court.stop();
  }
});
