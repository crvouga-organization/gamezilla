import { assert } from '@platform/assert-shared/singleton';
import type { ActorDefinition } from '@platform/async-shared/actor';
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
  type SpectatorWindow,
} from './simulation-spectator-playback';

export type SimulationWork = {
  readonly message: Message | null;
  readonly epoch: string;
  readonly origin: SimulationOrigin;
  readonly at: number;
  readonly target: number;
  readonly watching: boolean;
};

export type PreparedSimulation = {
  readonly tick: number;
  readonly revision: number;
  readonly state: unknown;
  readonly predicted: unknown;
  readonly agreed: boolean;
  readonly states: readonly unknown[];
  readonly pending: readonly SimulationInput<unknown>[];
  readonly watched: SpectatorWindow | null;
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
    validOrigin(value['origin']) &&
    validSignal(value['message'])
  );
}

function validFrame(value: unknown) {
  return (
    isPlainRecord(value) &&
    Number.isSafeInteger(value['tick']) &&
    isPlainRecord(value['state'])
  );
}

function validWindow(value: unknown) {
  return (
    value === null ||
    (isPlainRecord(value) &&
      Number.isFinite(value['tick']) &&
      validFrame(value['from']) &&
      (value['to'] === undefined || validFrame(value['to'])))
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
      validFrame(value) &&
      Number.isSafeInteger(value['revision']) &&
      validPrediction(value) &&
      validPending(value['pending']) &&
      validWindow(value['watched']))
  );
}

class SimulationWorker {
  private latest: SimulationSnapshotPayload | null = null;
  private state: unknown = null;
  private timeline: ReturnType<typeof replicaTimeline> | null = null;
  private readonly spectator;

  constructor(private readonly simulation: RegisteredSimulation) {
    assert.positive(
      simulation.timing.tickRate,
      'worker tick rate must be positive'
    );
    this.spectator = new SimulationSpectatorPlayback(simulation);
  }

  private snapshot(message: Message, work: SimulationWork) {
    assert.number(work.at, 'snapshot arrival time must be finite');
    const snapshot = acceptedSnapshot(message, work.epoch, this.latest);
    if (!snapshot) return null;
    const state = this.simulation.codec.decode(snapshot.state);
    if (state === null) return null;
    if (startsNewPlayback(this.latest, snapshot)) {
      this.timeline = null;
      this.spectator.reset();
    }
    this.latest = snapshot;
    this.state = state;
    if (!snapshot.paused) this.spectator.arrive(snapshot.tick, state, work.at);
    const { timeline, comparison } = reconcileTimeline(
      this.simulation,
      this.timeline,
      { snapshot, state, origin: () => work.origin }
    );
    this.timeline = timeline;
    return comparison ?? { predicted: null, agreed: false };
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

  run(work: SimulationWork): PreparedSimulation | null {
    const { message, epoch, at, target, watching } = work;
    let predicted: unknown = null;
    let agreed = false;
    if (message && SimulationStateChanged.is(message)) {
      const accepted = this.snapshot(message, work);
      if (!accepted) return null;
      predicted = accepted.predicted;
      agreed = accepted.agreed;
    } else if (message && !this.applyInput(message, epoch)) return null;
    const snapshot = this.latest;
    if (snapshot?.epoch !== epoch) return null;
    return {
      tick: snapshot.tick,
      revision: snapshot.revision,
      state: this.state,
      predicted,
      agreed,
      states: watching ? [] : this.predict(snapshot.tick, target),
      pending: this.timeline?.pending() ?? [],
      watched: watching ? this.spectator.window(at) : null,
    };
  }
}

export function simulationActor(
  name: string,
  simulation: RegisteredSimulation
): ActorDefinition<SimulationWork, PreparedSimulation | null> {
  return {
    name,
    input: validWork,
    output: validResult,
    create: () => {
      const worker = new SimulationWorker(simulation);
      return (work) => worker.run(work);
    },
  };
}
