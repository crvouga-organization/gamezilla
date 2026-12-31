import type {
  ActorDefinition,
  ActorRuntime,
} from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  type DisplayBeat,
  isDisplayBeat,
} from '@platform/clock-shared/display-beat';
import {
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import {
  insertReplicaInput,
  SimulationPlayerPlayback,
} from './simulation-correction';
import {
  SimulationInputRelayed,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
  SubmitSimulationInput,
} from './simulation-messages';
import {
  positionStream,
  type SimulationPosition,
  SimulationSpectatorPlayback,
  type SpectatedFrame,
  simulationPosition,
} from './simulation-playback';
import type {
  replicaTimeline,
  SimulationOrigin,
} from './simulation-replica-origin';
import {
  acceptedSnapshot,
  reconcileTimeline,
  replicaBase,
  simulationPredictionErrors,
  startsNewPlayback,
} from './simulation-replica-snapshots';

export type SimulationWork = {
  readonly message: Message | null;
  readonly epoch: string;
  readonly origin: SimulationOrigin;
  readonly at: number;
  readonly target: number;
  readonly watching: boolean;
  readonly stream?: boolean;
  readonly beat?: DisplayBeat;
  readonly player?: {
    readonly input: number;
    readonly onDevice: boolean;
    readonly held: readonly GameSide[];
  };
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
  readonly position?: SimulationPosition | null;
  readonly playerErrors?: readonly number[];
  readonly round?: number;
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

function validPlayer(value: unknown, watching: unknown) {
  return (
    value === undefined ||
    (watching === false &&
      isPlainRecord(value) &&
      Number.isSafeInteger(value['input']) &&
      typeof value['onDevice'] === 'boolean' &&
      Array.isArray(value['held']) &&
      value['held'].length <= GAME_SIDES.length &&
      value['held'].every((side: unknown) =>
        GAME_SIDES.some((key) => side === key)
      ))
  );
}

function validPace(stream: unknown, beat: unknown) {
  return (
    (stream === undefined || typeof stream === 'boolean') &&
    (beat === undefined || isDisplayBeat(beat))
  );
}

function validWork(value: unknown): value is SimulationWork {
  return (
    isPlainRecord(value) &&
    typeof value['epoch'] === 'string' &&
    Number.isFinite(value['at']) &&
    Number.isSafeInteger(value['target']) &&
    typeof value['watching'] === 'boolean' &&
    validPace(value['stream'], value['beat']) &&
    validPlayer(value['player'], value['watching']) &&
    validOrigin(value['origin']) &&
    validSignal(value['message'])
  );
}

function validSnapshot(value: unknown) {
  return (
    isPlainRecord(value) &&
    Number.isSafeInteger(value['tick']) &&
    (value['round'] === undefined || Number.isFinite(value['round'])) &&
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
    (value['playerErrors'] === undefined ||
      (Array.isArray(value['playerErrors']) &&
        value['playerErrors'].every(Number.isFinite))) &&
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
      (value['position'] == null || simulationPosition(value['position'])))
  );
}

class SimulationWorker {
  private latest: SimulationSnapshotPayload | null = null;
  private timeline: ReturnType<typeof replicaTimeline> | null = null;
  private readonly spectator;
  private readonly stream;
  private player: SimulationPlayerPlayback | null = null;
  private input: number | undefined;
  private encoded: unknown = null;
  private position = '';

  constructor(
    private readonly simulation: RegisteredSimulation,
    runtime?: ActorRuntime<SimulationPosition>
  ) {
    assert.positive(
      simulation.timing.tickRate,
      'worker tick rate must be positive'
    );
    this.spectator = new SimulationSpectatorPlayback(simulation);
    this.stream =
      runtime &&
      positionStream(runtime, simulation, (snapshot, at) =>
        this.sample(snapshot, at)
      );
  }

  private encode(state: unknown) {
    assert.defined(state, 'streaming requires a sampled state');
    if (this.encoded !== state) {
      this.position = this.simulation.codec.encode(state);
      this.encoded = state;
    }
    return this.position;
  }

  private sample(snapshot: SimulationSnapshotPayload, at: number) {
    const { epoch, revision } = snapshot;
    const { player, timeline, input } = this;
    if (input === undefined) {
      const frame = this.spectator.sample(at);
      return (
        frame && {
          epoch,
          revision,
          tick: frame.tick,
          position: this.encode(frame.state),
        }
      );
    }
    if (!player || !timeline) return null;
    const state = player.sample(timeline, player.target(snapshot, at), at);
    if (player.tick === null) return null;
    return {
      epoch,
      revision,
      input,
      tick: player.tick,
      ...(!player.predicted && { through: player.through }),
      position: state === null ? this.position : this.encode(state),
    };
  }

  private arrive(
    snapshot: SimulationSnapshotPayload,
    state: unknown,
    work: SimulationWork
  ) {
    assert.nonNegativeInteger(
      snapshot.tick,
      'arrival tick must be nonnegative'
    );
    if (this.stream && work.player)
      this.player ??= new SimulationPlayerPlayback(
        this.simulation,
        work.player.onDevice
      );
    if (startsNewPlayback(this.latest, snapshot)) {
      this.player?.reset(false);
      this.timeline = null;
      this.stream?.stop();
      this.spectator.reset();
    }
    this.latest = snapshot;
    this.player?.arrive(snapshot, work.at);
    if (!snapshot.paused)
      this.spectator.arrive({ tick: snapshot.tick, state }, work.at);
  }

  private snapshot(message: Message, work: SimulationWork) {
    assert.number(work.at, 'snapshot arrival time must be finite');
    const snapshot = acceptedSnapshot(message, work.epoch, this.latest);
    if (!snapshot) return null;
    const base = replicaBase(this.simulation, snapshot);
    if (base === null) return null;
    const { state } = base;
    this.arrive(snapshot, state, work);
    const { timeline, comparison } = reconcileTimeline(
      this.simulation,
      this.timeline,
      { snapshot, base, origin: () => work.origin }
    );
    this.timeline = timeline;
    if (comparison && !comparison.agreed) this.player?.correct();
    return {
      state,
      predicted: comparison?.predicted ?? null,
      agreed: comparison?.agreed ?? false,
    };
  }

  private applyInput(message: Message, work: SimulationWork): boolean {
    const { epoch } = work;
    if (
      !SimulationInputRelayed.is(message) &&
      !SubmitSimulationInput.is(message)
    )
      return false;
    if (this.latest?.epoch !== epoch) return false;
    const result = insertReplicaInput(
      this.simulation,
      this.timeline,
      message.payload,
      epoch
    );
    if (result === null) return false;
    if (SimulationInputRelayed.is(message)) {
      this.player?.relay(message.payload, result);
      return true;
    }
    const { playerId, sequence, tick } = message.payload;
    this.player?.stamp(playerId, sequence, tick);
    return this.player !== null && this.input !== work.player?.input;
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
    if (work.stream === false || snapshot.paused) {
      this.stream?.stop();
      return { states: [], pending: [], watched: null };
    }
    if (this.stream && work.stream && (work.watching || work.player)) {
      this.input = work.player?.input;
      const limit = work.watching
        ? tick
        : tick + this.simulation.timing.maxInputLeadTicks;
      return {
        states: [],
        pending: [],
        watched: null,
        position: this.stream.start(snapshot, work.at, limit, work.beat),
      };
    }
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
    let accepted = null;
    if (message && SimulationStateChanged.is(message)) {
      accepted = this.snapshot(message, work);
      if (!accepted) return null;
    } else if (message && !this.applyInput(message, work)) return null;
    const snapshot = this.latest;
    if (snapshot?.epoch !== epoch) return null;
    return this.prepare(snapshot, work, accepted);
  }

  private snapshotRound(state: unknown): number | undefined {
    return state === null ? undefined : this.simulation.rounds?.current(state);
  }

  private prepare(
    snapshot: SimulationSnapshotPayload,
    work: SimulationWork,
    accepted: Pick<PreparedSimulation, 'state' | 'predicted' | 'agreed'> | null
  ) {
    const { state, predicted, agreed } = accepted ?? {
      state: null,
      predicted: null,
      agreed: false,
    };
    const playback = this.playback(snapshot, work);
    const round = playback.position ? this.snapshotRound(state) : undefined;
    const base = {
      tick: snapshot.tick,
      revision: snapshot.revision,
      agreed,
      state: playback.position ? null : state,
      predicted: playback.position ? null : predicted,
      ...(round !== undefined && { round }),
      ...playback,
    };
    if (this.stream && work.player) {
      const errors =
        predicted === null
          ? []
          : simulationPredictionErrors(this.simulation, work.player.held, {
              predicted,
              authoritative: state,
              agreed: agreed ? 0 : null,
            });
      return {
        ...base,
        predicted: null,
        playerErrors: errors,
      };
    }
    return base;
  }
}

export function simulationActor(
  name: string,
  simulation: RegisteredSimulation
): ActorDefinition<
  SimulationWork,
  PreparedSimulation | null,
  SimulationPosition
> {
  return {
    name,
    input: validWork,
    output: validResult,
    event: simulationPosition,
    create: (runtime) => {
      const worker = new SimulationWorker(simulation, runtime);
      return (work) => worker.run(work);
    },
  };
}
