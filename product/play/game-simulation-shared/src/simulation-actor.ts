import type {
  ActorDefinition,
  ActorRuntime,
} from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import {
  SimulationInputRelayed,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
  SubmitSimulationInput,
} from './simulation-messages';
import type {
  replicaTimeline,
  SimulationOrigin,
} from './simulation-replica-origin';
import {
  acceptedSnapshot,
  reconcileTimeline,
  startsNewPlayback,
} from './simulation-replica-snapshots';
import {
  SimulationSpectatorPlayback,
  type SpectatedFrame,
  type SpectatorPosition,
  spectatorPosition,
  spectatorStream,
} from './simulation-spectator-playback';

export type SimulationWork = {
  readonly message: Message | null;
  readonly epoch: string;
  readonly origin: SimulationOrigin;
  readonly at: number;
  readonly target: number;
  readonly watching: boolean;
  readonly stream?: boolean;
};

export type PreparedSimulation = {
  readonly tick: number;
  readonly revision: number;
  readonly state: unknown;
  readonly predicted: unknown;
  readonly agreed: boolean;
  readonly states: readonly unknown[];
  readonly pending: readonly SimulationInput<unknown>[];
  readonly watched: SpectatedFrame | null;
  readonly position?: SpectatorPosition | null;
};

function validOrigin(origin: unknown) {
  return (
    isPlainRecord(origin) &&
    typeof origin['seed'] === 'string' &&
    Array.isArray(origin['bots']) &&
    origin['bots'].every(
      (bot: unknown) =>
        isPlainRecord(bot) &&
        typeof bot['side'] === 'string' &&
        ['easy', 'medium', 'hard'].includes(String(bot['difficulty']))
    )
  );
}

function validSignal(message: unknown) {
  return (
    message === null ||
    (isMessageEnvelope(message) &&
      (SimulationStateChanged.is(message) ||
        SimulationInputRelayed.is(message) ||
        SubmitSimulationInput.is(message)))
  );
}

function validWork(value: unknown): value is SimulationWork {
  return (
    isPlainRecord(value) &&
    typeof value['epoch'] === 'string' &&
    Number.isFinite(value['at']) &&
    Number.isSafeInteger(value['target']) &&
    typeof value['watching'] === 'boolean' &&
    (value['stream'] === undefined || typeof value['stream'] === 'boolean') &&
    validOrigin(value['origin']) &&
    validSignal(value['message'])
  );
}

function validSnapshot(value: unknown) {
  return (
    isPlainRecord(value) &&
    Number.isSafeInteger(value['tick']) &&
    (value['state'] === null || isPlainRecord(value['state']))
  );
}

function validSpectator(value: unknown) {
  return (
    value === null ||
    (isPlainRecord(value) &&
      Number.isFinite(value['tick']) &&
      isPlainRecord(value['state']))
  );
}

function validPending(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (input: unknown) =>
        isPlainRecord(input) &&
        typeof input['playerId'] === 'string' &&
        Number.isSafeInteger(input['sequence']) &&
        Number.isSafeInteger(input['tick']) &&
        'value' in input
    )
  );
}

function validPrediction(value: Record<string, unknown>) {
  return (
    Array.isArray(value['states']) &&
    value['states'].every(isPlainRecord) &&
    typeof value['agreed'] === 'boolean' &&
    (value['predicted'] === null || isPlainRecord(value['predicted']))
  );
}

function validResult(value: unknown): value is PreparedSimulation | null {
  return (
    value === null ||
    (isPlainRecord(value) &&
      validSnapshot(value) &&
      Number.isSafeInteger(value['revision']) &&
      validPrediction(value) &&
      validPending(value['pending']) &&
      validSpectator(value['watched']) &&
      (value['position'] == null || spectatorPosition(value['position'])))
  );
}

class SimulationWorker {
  private latest: SimulationSnapshotPayload | null = null;
  private timeline: ReturnType<typeof replicaTimeline> | null = null;
  private readonly spectator;
  private readonly stream;

  constructor(
    private readonly simulation: RegisteredSimulation,
    runtime?: ActorRuntime<SpectatorPosition>
  ) {
    assert.positive(
      simulation.timing.tickRate,
      'worker tick rate must be positive'
    );
    this.spectator = new SimulationSpectatorPlayback(simulation);
    this.stream =
      runtime && spectatorStream(runtime, simulation, this.spectator);
  }

  private snapshot(message: Message, work: SimulationWork) {
    assert.number(work.at, 'snapshot arrival time must be finite');
    const snapshot = acceptedSnapshot(message, work.epoch, this.latest);
    if (!snapshot) return null;
    const state = this.simulation.codec.decode(snapshot.state);
    if (state === null) return null;
    if (startsNewPlayback(this.latest, snapshot)) {
      this.timeline = null;
      this.stream?.stop();
      this.spectator.reset();
    }
    this.latest = snapshot;
    if (!snapshot.paused) this.spectator.arrive(snapshot.tick, state, work.at);
    const { timeline, comparison } = reconcileTimeline(
      this.simulation,
      this.timeline,
      { snapshot, state, origin: () => work.origin }
    );
    this.timeline = timeline;
    return {
      state,
      predicted: comparison?.predicted ?? null,
      agreed: comparison?.agreed ?? false,
    };
  }

  private applyInput(message: Message, epoch: string): boolean {
    if (
      !SimulationInputRelayed.is(message) &&
      !SubmitSimulationInput.is(message)
    )
      return false;
    const { playerId, sequence, tick, value } = message.payload;
    const parsed = this.simulation.parseInput(value);
    if (
      this.latest?.epoch !== epoch ||
      message.payload.epoch !== epoch ||
      parsed === null ||
      !this.timeline
    )
      return false;
    this.timeline.insert({ playerId, sequence, tick, value: parsed });
    return SimulationInputRelayed.is(message);
  }

  private predict(tick: number, target: number): unknown[] {
    const timeline = this.timeline;
    if (!timeline) return [];
    const { tickRate, snapshotRate } = this.simulation.timing;
    assert.positive(snapshotRate, 'worker snapshot rate must be positive');
    const horizon = tick + Math.ceil(tickRate / snapshotRate) + 3;
    const end = timeline.advanceTo(Math.max(horizon, target));
    const states: unknown[] = [];
    for (let next = tick + 1; next <= end; next++)
      states.push(timeline.heldAt(next));
    return states;
  }

  private playback(snapshot: SimulationSnapshotPayload, work: SimulationWork) {
    const { tick } = snapshot;
    assert.nonNegativeInteger(tick, 'playback tick must be nonnegative');
    if (this.stream && work.stream && work.watching && !snapshot.paused)
      return {
        states: [],
        pending: [],
        watched: null,
        position: this.stream.start(snapshot, work.at),
      };
    this.stream?.stop();
    if (work.watching)
      return {
        states: [],
        pending: [],
        watched: this.spectator.sample(work.at),
      };
    return {
      states: this.predict(tick, work.target),
      pending: this.timeline?.pending() ?? [],
      watched: null,
    };
  }

  run(work: SimulationWork): PreparedSimulation | null {
    const { message, epoch } = work;
    let state: unknown = null;
    let predicted: unknown = null;
    let agreed = false;
    if (message && SimulationStateChanged.is(message)) {
      const accepted = this.snapshot(message, work);
      if (!accepted) return null;
      state = accepted.state;
      predicted = accepted.predicted;
      agreed = accepted.agreed;
    } else if (message && !this.applyInput(message, epoch)) return null;
    const snapshot = this.latest;
    if (snapshot?.epoch !== epoch) return null;
    return {
      tick: snapshot.tick,
      revision: snapshot.revision,
      state,
      predicted,
      agreed,
      ...this.playback(snapshot, work),
    };
  }
}

export function simulationActor(
  name: string,
  simulation: RegisteredSimulation
): ActorDefinition<
  SimulationWork,
  PreparedSimulation | null,
  SpectatorPosition
> {
  return {
    name,
    input: validWork,
    output: validResult,
    event: spectatorPosition,
    create: (runtime) => {
      const worker = new SimulationWorker(simulation, runtime);
      return (work) => worker.run(work);
    },
  };
}
