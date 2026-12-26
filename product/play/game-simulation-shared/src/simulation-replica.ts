import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { RollbackTimeline } from './rollback-timeline';
import type { PreparedSimulation } from './simulation-actor';
import type { SimulationCommandOutbox } from './simulation-command-outbox';
import { SimulationPlayerPlayback } from './simulation-correction';
import {
  heldInputCadence,
  SimulationInputTiming,
} from './simulation-input-timing';
import {
  SimulationInputRelayed,
  type SimulationRelayedInputPayload,
  type SimulationSnapshotPayload,
  SubmitSimulationInput,
} from './simulation-messages';
import { SimulationSpectatorPlayback } from './simulation-playback';
import type { ReplicaOptions } from './simulation-replica-options';
import { UNKNOWN_SIMULATION_ORIGIN } from './simulation-replica-origin';
import {
  acceptedSnapshot,
  arrivalIntervalMs,
  type ReplicaBase,
  reconcileTimeline,
  replicaBase,
  replicaCommandOutbox,
  replicaPresentationDelayMs,
  simulationPredictionErrors,
  startsNewPlayback,
} from './simulation-replica-snapshots';

export type { SimulationReplicaSample } from './simulation-replica-options';

type Rendered = { readonly epoch: string; readonly tick: number };

export class SimulationReplica {
  private latest: SimulationSnapshotPayload | null = null;
  private latestBase: ReplicaBase | null = null;
  private timeline: RollbackTimeline<unknown, unknown> | null = null;
  private rendered: Rendered | null = null;
  private receivedAt = 0;
  private readonly cadence = heldInputCadence();
  private measuredAt = Number.NEGATIVE_INFINITY;
  private resynchronized = 0;
  private corrections = 0;
  private readonly changedAt = new Map<GameSide, number>();
  private inputRenderMs: number[] = [];
  private readonly playback: SimulationPlayerPlayback;
  private change = 0;
  private respondAt = 0;
  private streaming = false;
  private readonly inputTiming;
  private readonly sequences = new Map<GameSide, number>();
  private readonly lastTicks = new Map<GameSide, number>();
  private readonly held = new Map<GameSide, unknown>();
  private readonly changed = new Set<GameSide>();
  private heldOn: { readonly epoch: string; readonly paused: boolean } | null =
    null;
  private readonly commands: SimulationCommandOutbox | null;
  private readonly spectator: SimulationSpectatorPlayback;

  constructor(private readonly options: ReplicaOptions) {
    const timing = options.simulation.timing;
    assert.positive(timing.tickRate, 'replica tickRate must be positive');
    this.spectator = new SimulationSpectatorPlayback(options.simulation);
    this.playback = new SimulationPlayerPlayback(
      options.simulation,
      options.onDevice
    );
    this.inputTiming = new SimulationInputTiming(
      Math.min(64, timing.maxQueuedInputs)
    );
    this.commands = replicaCommandOutbox(options);
  }

  private remoteFrame: PreparedSimulation['watched'] = null;
  private requestFrame: ((target: number) => void) | undefined;

  offload(request: ((target: number) => void) | undefined): void {
    assert.ok(
      request === undefined || typeof request === 'function',
      'frame requester must be callable'
    );
    if (!request && this.rendered && this.options.watching())
      this.spectator.resume(this.rendered.tick, this.options.clock.now());
    this.streaming = false;
    this.requestFrame = request;
    this.remoteFrame = null;
  }

  current(epoch: string, frame: PreparedSimulation): boolean {
    return (
      this.latest?.epoch === epoch &&
      this.latest.revision === frame.revision &&
      this.latest.tick === frame.tick
    );
  }

  prepare(frame: PreparedSimulation): void {
    if (
      frame.revision !== this.latest?.revision ||
      frame.tick !== this.timeline?.confirmedTick()
    )
      return;
    assert.nonNegativeInteger(frame.tick, 'prepared tick must be nonnegative');
    this.streaming = frame.playerErrors !== undefined;
    if (this.streaming) return;
    this.remoteFrame = frame.watched;
    if (!frame.watched && !frame.position)
      this.timeline.restorePrediction(frame.states, frame.pending);
  }

  receive(
    message: Message,
    expectedEpoch: string,
    prepared?: PreparedSimulation,
    arrivedAt?: number
  ): boolean {
    assert.string(expectedEpoch, 'expected epoch must be a string');
    if (SimulationInputRelayed.is(message))
      return this.relayed(message.payload, expectedEpoch);
    const snapshot = acceptedSnapshot(message, expectedEpoch, this.latest);
    if (snapshot === null) return false;
    const base = replicaBase(this.options.simulation, snapshot, prepared);
    if (base === null) return false;
    const previous = this.latest;
    if (startsNewPlayback(previous, snapshot))
      this.resetForNewPlayback(previous, snapshot);
    const arrivalMs = this.receivedAt;
    this.latest = snapshot;
    this.latestBase = base;
    this.heldOn = null;
    this.commands?.acknowledge(
      snapshot.acknowledged,
      prepared?.round ?? this.options.simulation.rounds?.current(base.state)
    );
    this.receivedAt = arrivedAt ?? this.options.clock.now();
    this.playback.arrive(snapshot, this.receivedAt);
    if (!snapshot.paused) {
      this.spectator.arrive(base, this.receivedAt);
    }
    const predictionErrors = this.reconcile(snapshot, base, prepared);
    this.measure(
      previous !== null,
      this.inputTiming.acknowledgeAll(snapshot.acknowledged, this.receivedAt),
      predictionErrors,
      arrivalIntervalMs(previous, snapshot, this.receivedAt - arrivalMs)
    );
    return true;
  }

  private relayed(
    payload: SimulationRelayedInputPayload,
    expectedEpoch: string
  ): boolean {
    const timeline = this.timeline;
    if (
      timeline === null ||
      payload.epoch !== expectedEpoch ||
      payload.epoch !== this.latest?.epoch
    )
      return false;
    const value = this.options.simulation.parseInput(payload.value);
    if (value === null) return false;
    const result = timeline.insert({
      playerId: payload.playerId,
      sequence: payload.sequence,
      tick: payload.tick,
      value,
    });
    this.playback.relay(payload, result);
    return (
      result === 'inserted' || result === 'moved' || result === 'unchanged'
    );
  }

  private resetForNewPlayback(
    previous: SimulationSnapshotPayload | null,
    snapshot: SimulationSnapshotPayload
  ): void {
    assert.nonNegativeInteger(snapshot.tick, 'playback tick invalid');
    this.inputTiming.clear();
    this.timeline = null;
    const heldOn = previous ?? this.heldOn;
    if (heldOn?.epoch !== snapshot.epoch || heldOn.paused !== snapshot.paused)
      this.held.clear();
    if (this.rendered?.epoch !== snapshot.epoch) {
      this.rendered = null;
      this.lastTicks.clear();
      this.sequences.clear();
    }
    this.commands?.reset(snapshot.acknowledged);
    this.playback.reset(false);
    this.respondAt = 0;
    this.spectator.reset();
  }

  private reconcile(
    snapshot: SimulationSnapshotPayload,
    base: ReplicaBase,
    prepared?: PreparedSimulation
  ): readonly number[] {
    assert.nonNegativeInteger(
      snapshot.tick,
      'snapshot tick must be nonnegative'
    );
    assert.ok(
      !prepared ||
        (prepared.tick === snapshot.tick &&
          prepared.revision === snapshot.revision),
      'prepared prediction must match the snapshot'
    );
    const { simulation, origin } = this.options;
    const { timeline, comparison } = reconcileTimeline(
      simulation,
      this.timeline,
      { snapshot, base, origin: origin ?? (() => UNKNOWN_SIMULATION_ORIGIN) },
      prepared
    );
    this.timeline = timeline;
    if (!comparison) return [];
    if (!comparison.agreed) {
      this.corrections++;
      this.playback.correct();
    }
    if (prepared?.playerErrors) return prepared.playerErrors;
    return comparison.predicted === null
      ? []
      : simulationPredictionErrors(simulation, this.held.keys(), {
          predicted: comparison.predicted,
          authoritative: base.state,
          agreed: comparison.agreed ? 0 : null,
        });
  }

  control(side: GameSide, input: unknown): boolean {
    this.options.wake?.();
    const value = this.options.simulation.parseInput(input);
    if (value === null || this.latest === null || this.latest.paused)
      return false;
    if (this.commands !== null) return this.command(side, value);
    const previous = this.held.get(side);
    this.held.set(side, value);
    if (
      previous === undefined ||
      JSON.stringify(previous) !== JSON.stringify(value)
    ) {
      if (!this.changedAt.has(side))
        this.changedAt.set(side, this.options.clock.now());
      this.changed.add(side);
      this.pump();
    }
    return true;
  }

  private command(side: GameSide, value: unknown): boolean {
    const snapshot = this.latest;
    const commands = this.commands;
    if (snapshot === null || commands === null || this.isStale()) return false;
    const sequence = commands.next(side, this.lastSequence(side));
    if (sequence === null) return false;
    const now = this.options.clock.now();
    const planned = this.inputTick(snapshot, now);
    const tick = Math.max(planned, this.lastTicks.get(side) ?? 0);
    if (!this.changedAt.has(side)) this.changedAt.set(side, now);
    return this.submit(side, { sequence, tick, value });
  }

  pump(): void {
    if (!this.held.size) return;
    const snapshot = this.latest;
    const now = this.options.clock.now();
    if (
      snapshot === null ||
      this.commands !== null ||
      snapshot.paused ||
      now - this.receivedAt > 1000
    )
      return;
    if (
      !this.cadence(this.changed, now, this.options.simulation.timing.tickRate)
    )
      return;
    const tick = this.inputTick(snapshot, now);
    if (tick - snapshot.tick > this.options.simulation.timing.maxInputLeadTicks)
      return;
    for (const [side, value] of this.held)
      this.hold(side, value, Math.max(tick, this.lastTicks.get(side) ?? 0));
    this.changed.clear();
  }

  private hold(side: GameSide, value: unknown, tick: number): void {
    if (tick === this.lastTicks.get(side) && !this.changed.has(side)) return;
    const sequence = this.lastSequence(side) + 1;
    this.submit(side, { sequence, tick, value });
  }

  private lastSequence(side: GameSide): number {
    const answered = this.latest?.acknowledged[side] ?? 0;
    return Math.max(this.sequences.get(side) ?? 0, answered);
  }

  private submit(
    side: GameSide,
    input: {
      readonly sequence: number;
      readonly tick: number;
      readonly value: unknown;
    }
  ): boolean {
    const snapshot = this.latest;
    if (snapshot === null) return false;
    const now = this.options.clock.now();
    assert.positiveInteger(
      input.sequence,
      'submitted sequence must be positive'
    );
    this.sequences.set(side, input.sequence);
    this.lastTicks.set(side, input.tick);
    this.timeline?.insert({ playerId: side, ...input });
    if (this.commands || this.changed.has(side)) {
      this.change++;
      this.respondAt = input.tick;
    }
    this.playback.stamp(side, input.sequence, input.tick);
    this.inputTiming.record(side, input.sequence, now);
    const sent = this.options.send(
      SubmitSimulationInput({
        version: 1,
        epoch: snapshot.epoch,
        playerId: side,
        ...input,
      })
    );
    if (sent === null) {
      this.reset();
      return false;
    }
    return true;
  }

  private inputTick(snapshot: SimulationSnapshotPayload, now: number): number {
    const rendered = Math.round(this.sampledTick() ?? snapshot.tick);
    return (
      Math.max(rendered, Math.floor(this.playback.target(snapshot, now))) + 1
    );
  }

  playerInput(): number {
    return this.change;
  }

  heldSides(): readonly GameSide[] {
    return [...this.held.keys()];
  }

  display(frame: Rendered & { readonly through?: number }): void {
    assert.number(frame.tick, 'displayed tick must be finite');
    const now = this.options.clock.now();
    this.measureIfDue(now);
    if (frame === this.rendered) return;
    this.rendered = frame;
    if (!this.options.watching()) {
      this.playback.follow(frame.through ?? frame.tick, now);
      if (!this.respondAt) this.recordInputRender(now);
    }
  }

  needsFeedback(input: number, tick: number): boolean {
    const snapshot = this.latest;
    if (!snapshot || snapshot.paused) return false;
    assert.number(tick, 'feedback tick must be finite');
    if (input !== this.change) return true;
    if (tick >= this.respondAt) {
      this.respondAt = 0;
      return false;
    }
    return (
      this.playback.target(snapshot, this.options.clock.now()) >= this.respondAt
    );
  }

  sampledTick(): number | null {
    return this.rendered?.tick ?? null;
  }

  sample(): unknown | null {
    const snapshot = this.latest;
    if (snapshot === null) return null;
    const now = this.options.clock.now();
    this.measureIfDue(now);
    const timeline = this.timeline;
    if (timeline === null || snapshot.paused)
      return this.latestBase?.state ?? null;
    const watched = this.watched(snapshot.epoch, now);
    if (watched !== null) return watched.state;
    return this.predicted(snapshot, timeline, now);
  }

  private watched(epoch: string, now: number): { state: unknown } | null {
    assert.number(now, 'spectator sample timestamp must be finite');
    if (!this.options.watching()) return null;
    if (this.remoteFrame) this.requestFrame?.(0);
    const watched = this.remoteFrame ?? this.spectator.sample(now);
    if (watched !== null) this.rendered = { epoch, tick: watched.tick };
    return watched;
  }

  private predicted(
    snapshot: SimulationSnapshotPayload,
    timeline: RollbackTimeline<unknown, unknown>,
    now: number
  ): unknown | null {
    assert.number(now, 'predicted sample timestamp must be finite');
    this.playback.tick = this.rendered?.tick ?? null;
    const state = this.playback.sample(
      timeline,
      this.playback.target(snapshot, now),
      now,
      this.streaming ? undefined : this.requestFrame
    );
    const tick = this.playback.tick;
    if (state === null || tick === null) return null;
    this.rendered = { epoch: snapshot.epoch, tick };
    if (this.playback.predicted) this.recordInputRender(now);
    return state;
  }

  private measureIfDue(now: number): void {
    assert.number(now, 'measurement timestamp must be finite');
    if (now - this.measuredAt < 1000) return;
    this.measuredAt = now;
    this.measure(false);
  }

  private recordInputRender(now: number): void {
    if (!this.changedAt.size) return;
    for (const [side, changed] of this.changedAt) {
      if (this.inputRenderMs.length < 256)
        this.inputRenderMs.push(now - changed);
      this.changedAt.delete(side);
    }
  }

  confirmedPosition(): string | null {
    const snapshot = this.latest;
    if (snapshot === null) return null;
    const timeline = this.timeline;
    return timeline === null || this.streaming
      ? snapshot.state
      : this.options.simulation.codec.encode(timeline.confirmed());
  }

  isPaused(): boolean {
    return this.latest?.paused ?? true;
  }

  freshForMs(): number {
    return this.latest === null
      ? -1
      : 1000 - (this.options.clock.now() - this.receivedAt);
  }

  isStale(): boolean {
    return this.freshForMs() < 0;
  }

  release(): void {
    this.options.wake?.();
    this.held.clear();
    this.changed.clear();
  }

  reset(): void {
    assert.defined(this.options.clock, 'replica clock must remain defined');
    this.forget();
    this.held.clear();
    this.heldOn = null;
  }

  resynchronize(): void {
    assert.nonNegativeInteger(this.resynchronized, 'resync count invalid');
    this.resynchronized++;
    if (this.latest !== null)
      this.heldOn = { epoch: this.latest.epoch, paused: this.latest.paused };
    this.forget();
  }

  private forget(): void {
    assert.defined(this.playback, 'replica playback clock must remain defined');
    this.remoteFrame = null;
    this.latest = null;
    this.latestBase = null;
    this.timeline = null;
    this.commands?.reset({});
    this.changedAt.clear();
    this.inputTiming.clear();
    this.playback.reset(true);
    this.respondAt = 0;
    this.spectator.reset();
  }

  private drainInputRender(): readonly number[] {
    assert.array(this.inputRenderMs, 'input render samples must be an array');
    if (this.inputRenderMs.length === 0) return [];
    const drained = this.inputRenderMs;
    this.inputRenderMs = [];
    return drained;
  }

  private presentationDelayMs(now: number): number | null {
    const snapshot = this.latest;
    if (snapshot === null || this.rendered === null) return null;
    return replicaPresentationDelayMs(
      this.playback.authorityTick(snapshot, now),
      this.rendered.tick,
      this.options.simulation.timing.tickRate
    );
  }

  private measure(
    reconciled: boolean,
    acknowledgmentMs: readonly number[] = [],
    predictionErrors: readonly number[] = [],
    arrivalIntervalMs: number | null = null
  ): void {
    const now = this.options.clock.now();
    this.options.measure({
      snapshotAgeMs: Math.max(0, now - this.receivedAt),
      presentationDelayMs: this.presentationDelayMs(now),
      arrivalIntervalMs,
      playbackSnaps: this.corrections,
      resyncs: this.resynchronized,
      inputRenderMs: this.drainInputRender(),
      pendingInputs:
        (this.commands?.outstanding() ?? 0) +
        (this.timeline?.pendingCount() ?? 0),
      reconciled,
      acknowledgmentMs,
      predictionErrors,
    });
  }
}
