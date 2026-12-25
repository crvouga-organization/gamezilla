import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { RollbackTimeline } from './rollback-timeline';
import type { PreparedSimulation } from './simulation-actor';
import { SimulationAuthorityClock } from './simulation-authority-clock';
import type { SimulationCommandOutbox } from './simulation-command-outbox';
import { redrawnAt, SimulationCorrection } from './simulation-correction';
import type { SimulationInputLead } from './simulation-input-lead';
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
import { SimulationPlayhead } from './simulation-playhead';
import type { ReplicaOptions } from './simulation-replica-options';
import { UNKNOWN_SIMULATION_ORIGIN } from './simulation-replica-origin';
import {
  acceptedSnapshot,
  arrivalIntervalMs,
  reconcileTimeline,
  replicaAuthorityTick,
  replicaCommandOutbox,
  replicaInputLead,
  replicaPresentationDelayMs,
  simulationPredictionErrors,
  startsNewPlayback,
} from './simulation-replica-snapshots';
import { SimulationSpectatorPlayback } from './simulation-spectator-playback';

export type { SimulationReplicaSample } from './simulation-replica-options';

type Rendered = { readonly epoch: string; readonly tick: number };

export class SimulationReplica {
  private latest: SimulationSnapshotPayload | null = null;
  private latestState: unknown = null;
  private timeline: RollbackTimeline<unknown, unknown> | null = null;
  private rendered: Rendered | null = null;
  private receivedAt = 0;
  private readonly cadence = heldInputCadence();
  private measuredAt = Number.NEGATIVE_INFINITY;
  private resynchronized = 0;
  private corrections = 0;
  private readonly changedAt = new Map<GameSide, number>();
  private inputRenderMs: number[] = [];
  private readonly playback: SimulationAuthorityClock;
  private readonly inputTiming;
  private readonly lead: SimulationInputLead;
  private readonly stamped = new Map<string, number>();
  private readonly sequences = new Map<GameSide, number>();
  private readonly lastTicks = new Map<GameSide, number>();
  private readonly held = new Map<GameSide, unknown>();
  private readonly changed = new Set<GameSide>();
  private heldOn: { readonly epoch: string; readonly paused: boolean } | null =
    null;
  private readonly commands: SimulationCommandOutbox | null;
  private readonly spectator: SimulationSpectatorPlayback;
  private readonly correction: SimulationCorrection;
  private readonly pace: SimulationPlayhead;

  constructor(private readonly options: ReplicaOptions) {
    const timing = options.simulation.timing;
    assert.positive(timing.tickRate, 'replica tickRate must be positive');
    this.spectator = new SimulationSpectatorPlayback(options.simulation);
    this.correction = new SimulationCorrection(options.simulation);
    this.pace = new SimulationPlayhead(timing.tickRate);
    this.playback = new SimulationAuthorityClock(timing.tickRate);
    this.inputTiming = new SimulationInputTiming(
      Math.min(64, timing.maxQueuedInputs)
    );
    this.lead = replicaInputLead(options);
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
    this.requestFrame = request;
    this.remoteFrame = null;
  }

  prepare(frame: PreparedSimulation): void {
    if (
      frame.revision !== this.latest?.revision ||
      frame.tick !== this.timeline?.confirmedTick()
    )
      return;
    assert.nonNegativeInteger(frame.tick, 'prepared tick must be nonnegative');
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
    const state =
      prepared?.state ?? this.options.simulation.codec.decode(snapshot.state);
    if (state === null) return false;
    const previous = this.latest;
    if (startsNewPlayback(previous, snapshot))
      this.resetForNewPlayback(previous, snapshot);
    const arrivalMs = this.receivedAt;
    this.latest = snapshot;
    this.latestState = state;
    this.heldOn = null;
    this.commands?.acknowledge(
      snapshot.acknowledged,
      this.options.simulation.rounds?.current(state)
    );
    this.receivedAt = arrivedAt ?? this.options.clock.now();
    if (!snapshot.paused) {
      this.playback.arrive(snapshot.tick, this.receivedAt);
      this.spectator.arrive(snapshot.tick, state, this.receivedAt);
    }
    const predictionErrors = this.reconcile(snapshot, state, prepared);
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
    const key = `${payload.playerId}:${payload.sequence}`;
    const stampedTick = this.stamped.get(key);
    if (stampedTick !== undefined) {
      this.stamped.delete(key);
      this.lead.observe(stampedTick, payload.at);
    }
    const result = timeline.insert({
      playerId: payload.playerId,
      sequence: payload.sequence,
      tick: payload.tick,
      value,
    });
    if (result === 'inserted' || result === 'moved') this.correction.mark();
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
    this.stamped.clear();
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
    this.playback.reset();
    this.spectator.reset();
    this.correction.reset();
    this.pace.reset();
  }

  private reconcile(
    snapshot: SimulationSnapshotPayload,
    state: unknown,
    prepared?: PreparedSimulation
  ): readonly number[] {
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
      { snapshot, state, origin: origin ?? (() => UNKNOWN_SIMULATION_ORIGIN) },
      prepared
    );
    this.timeline = timeline;
    if (!comparison) return [];
    if (!comparison.agreed) {
      this.corrections++;
      this.correction.mark();
    }
    return comparison.predicted === null
      ? []
      : simulationPredictionErrors(simulation, this.held.keys(), {
          predicted: comparison.predicted,
          authoritative: state,
          agreed: comparison.agreed ? 0 : null,
        });
  }

  control(side: GameSide, input: unknown): boolean {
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
    this.sequences.set(side, input.sequence);
    this.lastTicks.set(side, input.tick);
    this.timeline?.insert({ playerId: side, ...input });
    if (this.stamped.size < 256)
      this.stamped.set(`${side}:${input.sequence}`, input.tick);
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

  private authorityTick(
    snapshot: SimulationSnapshotPayload,
    now: number
  ): number {
    if (this.playback.started())
      return Math.max(snapshot.tick, this.playback.tick(now));
    return replicaAuthorityTick(
      snapshot.tick,
      this.receivedAt,
      now,
      this.options.simulation.timing.tickRate
    );
  }

  private presentTarget(
    snapshot: SimulationSnapshotPayload,
    now: number
  ): number {
    return this.authorityTick(snapshot, now) + this.lead.current();
  }

  private inputTick(snapshot: SimulationSnapshotPayload, now: number): number {
    const rendered = Math.round(this.sampledTick() ?? snapshot.tick);
    return (
      Math.max(rendered, Math.floor(this.presentTarget(snapshot, now))) + 1
    );
  }

  displaySpectator({ epoch, tick }: Rendered): void {
    assert.number(tick, 'spectator tick must be finite');
    this.measureIfDue(this.options.clock.now());
    this.rendered = { epoch, tick };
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
    if (timeline === null || snapshot.paused) return this.latestState;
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
    const { simulation } = this.options;
    const target = this.presentTarget(snapshot, now);
    const at = Math.max(
      timeline.confirmedTick(),
      this.rendered?.tick ?? Number.NEGATIVE_INFINITY,
      this.pace.advance(target, now)
    );
    if (!timeline.advancePrediction(at, this.requestFrame)) return null;
    const tick = Math.min(at, timeline.presentTick());
    this.pace.hold(tick);
    const state = redrawnAt(simulation, timeline, tick) ?? timeline.present();
    const { canPresentPrediction, presentPrediction } = simulation.presentation;
    if (canPresentPrediction?.(timeline.confirmed(), state) === false) {
      const confirmed = timeline.confirmedTick();
      if (this.rendered !== null && confirmed < this.rendered.tick) return null;
      this.rendered = { epoch: snapshot.epoch, tick: confirmed };
      return timeline.confirmed();
    }
    this.rendered = { epoch: snapshot.epoch, tick };
    this.recordInputRender(now);
    const predicted = this.correction.present(state, tick, now, (shown) =>
      redrawnAt(simulation, timeline, shown)
    );
    return presentPrediction?.(timeline.confirmed(), predicted) ?? predicted;
  }

  private measureIfDue(now: number): void {
    assert.number(now, 'measurement timestamp must be finite');
    if (now - this.measuredAt < 1000) return;
    this.measuredAt = now;
    this.measure(false);
  }

  private recordInputRender(now: number): void {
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
    return timeline === null
      ? snapshot.state
      : this.options.simulation.codec.encode(timeline.confirmed());
  }

  isPaused(): boolean {
    return this.latest?.paused ?? true;
  }

  isStale(): boolean {
    return (
      this.latest === null || this.options.clock.now() - this.receivedAt > 1000
    );
  }

  release(): void {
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
    this.latestState = null;
    this.timeline = null;
    this.commands?.reset({});
    this.changedAt.clear();
    this.stamped.clear();
    this.inputTiming.clear();
    this.playback.reset();
    this.spectator.reset();
    this.correction.reset();
    this.pace.reset();
    this.lead.reset();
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
      this.authorityTick(snapshot, now),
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
