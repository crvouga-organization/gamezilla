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
import { reconcileTimeline } from './simulation-reconcile';
import type {
  replicaTimeline,
  SimulationOrigin,
} from './simulation-replica-origin';
import {
  acceptedSnapshot,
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

function validWork(value: unknown): value is SimulationWork {
  if (!isPlainRecord(value)) return false;
  const message = value['message'];
  const origin = value['origin'];
  return (
    typeof value['epoch'] === 'string' &&
    Number.isFinite(value['at']) &&
    Number.isSafeInteger(value['target']) &&
    typeof value['watching'] === 'boolean' &&
    isPlainRecord(origin) &&
    typeof origin['seed'] === 'string' &&
    Array.isArray(origin['bots']) &&
    origin['bots'].every(
      (bot: unknown) =>
        isPlainRecord(bot) &&
        typeof bot['side'] === 'string' &&
        ['easy', 'medium', 'hard'].includes(String(bot['difficulty']))
    ) &&
    (message === null ||
      (isMessageEnvelope(message) &&
        (SimulationStateChanged.is(message) ||
          SimulationInputRelayed.is(message) ||
          SubmitSimulationInput.is(message))))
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

function validResult(value: unknown): value is PreparedSimulation | null {
  return (
    value === null ||
    (isPlainRecord(value) &&
      Number.isSafeInteger(value['tick']) &&
      Number.isSafeInteger(value['revision']) &&
      isPlainRecord(value['state']) &&
      Array.isArray(value['states']) &&
      value['states'].every(isPlainRecord) &&
      typeof value['agreed'] === 'boolean' &&
      (value['predicted'] === null || isPlainRecord(value['predicted'])) &&
      Array.isArray(value['pending']) &&
      value['pending'].every(
        (input: unknown) =>
          isPlainRecord(input) &&
          typeof input['playerId'] === 'string' &&
          Number.isSafeInteger(input['sequence']) &&
          Number.isSafeInteger(input['tick']) &&
          'value' in input
      ) &&
      validWindow(value['watched']))
  );
}

class SimulationWorker {
  private latest: SimulationSnapshotPayload | null = null;
  private state: unknown = null;
  private timeline: ReturnType<typeof replicaTimeline> | null = null;
  private readonly spectator;

  constructor(private readonly simulation: RegisteredSimulation) {
    this.spectator = new SimulationSpectatorPlayback(simulation);
  }

  private snapshot(message: Message, work: SimulationWork) {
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

  run(work: SimulationWork): PreparedSimulation | null {
    const { message, epoch, at, target, watching } = work;
    let predicted: unknown = null;
    let agreed = false;
    if (message && SimulationStateChanged.is(message)) {
      const accepted = this.snapshot(message, work);
      if (!accepted) return null;
      predicted = accepted.predicted;
      agreed = accepted.agreed;
    }
    const snapshot = this.latest;
    if (!snapshot || snapshot.epoch !== epoch) return null;
    const timeline = this.timeline;
    if (
      message &&
      (SimulationInputRelayed.is(message) || SubmitSimulationInput.is(message))
    ) {
      const {
        playerId,
        sequence,
        tick,
        value,
        epoch: sentEpoch,
      } = message.payload;
      const parsed = this.simulation.parseInput(value);
      if (sentEpoch !== epoch || parsed === null || !timeline) return null;
      timeline.insert({ playerId, sequence, tick, value: parsed });
      if (SubmitSimulationInput.is(message)) return null;
    }
    const states: unknown[] = [];
    if (timeline && !watching) {
      // Cover the next snapshot interval plus the initial network input lead.
      const { tickRate, snapshotRate } = this.simulation.timing;
      const horizon = snapshot.tick + Math.ceil(tickRate / snapshotRate) + 3;
      const end = timeline.advanceTo(Math.max(horizon, target));
      for (let tick = snapshot.tick + 1; tick <= end; tick++)
        states.push(timeline.heldAt(tick));
    }
    return {
      tick: snapshot.tick,
      revision: snapshot.revision,
      state: this.state,
      predicted,
      agreed,
      states,
      pending: timeline?.pending() ?? [],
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
