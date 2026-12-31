import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import {
  type DisplayBeat,
  isPictureLate,
} from '@platform/clock-shared/display-beat';
import type { Message } from '@platform/message-shared/message';
import {
  type PreparedSimulation,
  type SimulationWork,
  simulationActor,
} from './simulation-actor';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from './simulation-messages';
import type { SimulationPosition } from './simulation-playback';
import type { SimulationReplica } from './simulation-replica';
import type { ReplicaOptions } from './simulation-replica-options';
import { UNKNOWN_SIMULATION_ORIGIN } from './simulation-replica-origin';

type Options = ReplicaOptions & {
  readonly gameId?: string;
  readonly generation: () => string | undefined;
  readonly isReady: () => boolean;
  readonly accepted?: ((message: Message) => void) | undefined;
};

type Remote = ActorRef<
  SimulationWork,
  PreparedSimulation | null,
  SimulationPosition
>;

const MOST_COMING = 8;

export class SimulationDispatch {
  private actor: Remote | null = null;
  private readonly pending = new Set<SimulationWork>();
  private framePending = false;
  private disabled = false;
  private latest: SimulationPosition | null = null;
  private coming: readonly SimulationPosition[] = [];
  private beat: DisplayBeat | undefined;
  private playerStream = false;
  private encoded: unknown = null;
  private position: string | null = null;
  private visible = true;

  setVisible(visible: boolean): void {
    assert.ok(
      typeof visible === 'boolean',
      'presentation visibility must be boolean'
    );
    if (this.visible === visible) return;
    this.visible = visible;
    if (this.actor) this.post(null, 0);
  }

  samplePosition(
    seenAt = this.options.clock.now(),
    beat?: DisplayBeat
  ): string | null {
    assert.ok(
      this.latest === null || this.actor !== null,
      'streamed position requires a live actor'
    );
    this.beat = beat;
    if (!this.visible) return this.position;
    if (this.actor && this.replica.isPaused())
      return this.replica.confirmedPosition() ?? this.position;
    this.turnTo(seenAt);
    if (!this.streamed(seenAt)) {
      const state = this.replica.sample(seenAt);
      if (state !== null && state !== this.encoded) {
        this.encoded = state;
        this.position = this.options.simulation.codec.encode(state);
      }
    }
    return this.position;
  }

  private turnTo(seenAt: number): void {
    assert.number(seenAt, 'a frame is seen at a finite time');
    const [first] = this.coming;
    if (first === undefined) return;
    const soon = seenAt + (this.beat?.everyMs ?? 0) / 2;
    const due = this.coming.filter((frame) => (frame.seenAt ?? 0) <= soon);
    this.latest = due.at(-1) ?? this.latest ?? first;
    this.coming = this.coming.slice(due.length);
  }

  private streamed(seenAt: number): boolean {
    assert.ok(this.visible, 'streaming requires a visible presentation');
    const frame = this.latest;
    if (!frame) return this.playerStream;
    if (frame.epoch !== this.options.generation()) return true;
    if ((frame.input === undefined) !== this.options.watching()) return false;
    if (frame.input !== undefined) {
      const tick = frame.through ?? frame.tick;
      if (this.replica.needsFeedback(frame.input, tick, seenAt)) return false;
      if (this.isLate(frame, seenAt)) return false;
      if (frame.tick < (this.replica.sampledTick() ?? 0)) return true;
    }
    this.replica.display(frame, seenAt);
    this.encoded = null;
    this.position = frame.position;
    return true;
  }

  private isLate({ seenAt: madeFor }: SimulationPosition, seenAt: number) {
    assert.number(seenAt, 'a frame is seen at a finite time');
    const { beat } = this;
    if (beat === undefined || madeFor === undefined) return false;
    return isPictureLate(beat, madeFor, seenAt);
  }

  constructor(
    private readonly options: Options,
    private readonly replica: SimulationReplica
  ) {}

  reset(): void {
    assert.ok(
      this.actor !== null || this.pending.size === 0,
      'pending work requires an actor'
    );
    this.latest = null;
    this.coming = [];
    this.playerStream = false;
    this.encoded = null;
    this.position = null;
    this.actor?.stop();
    this.actor = null;
    this.pending.clear();
    this.framePending = false;
    this.replica.offload(undefined);
  }

  healthCheckInMs(): number {
    const oldest = this.pending.values().next().value;
    return oldest
      ? Math.max(0, 500 - (this.options.clock.now() - oldest.at))
      : Infinity;
  }

  checkHealth(): void {
    if (this.healthCheckInMs() === 0) this.fallback();
  }

  private fallback(): void {
    assert.ok(this.actor !== null, 'fallback requires an active actor');
    const pending = [...this.pending];
    const position = this.position;
    this.reset();
    this.position = position;
    this.disabled = true;
    for (const queued of pending) this.apply(queued);
  }

  warm(): void {
    if (this.visible && this.options.isReady()) this.open();
  }

  private open(): void {
    assert.ok(
      !this.disabled || this.actor === null,
      'disabled dispatch cannot retain an actor'
    );
    const { gameId, simulation } = this.options;
    if (this.disabled || this.actor || !gameId) return;
    try {
      const actor = openRemoteActor(
        simulationActor(gameId + '-simulation', simulation)
      );
      if (!actor) {
        this.disabled = true;
        return;
      }
      this.actor = actor;
      actor.subscribe((frame) => {
        if (this.actor !== actor || !this.visible || !this.options.isReady())
          return;
        const newest = this.coming.at(-1) ?? this.latest;
        if (
          frame.epoch === this.options.generation() &&
          frame.revision === newest?.revision &&
          frame.input === newest.input &&
          frame.tick >= newest.tick
        ) {
          this.expect(frame);
          this.options.wake?.();
        }
      });
      this.replica.offload((target) => {
        if (!this.framePending) this.post(null, target);
      });
    } catch {
      this.disabled = true;
    }
  }

  private expect(frame: SimulationPosition): void {
    assert.ok(this.actor !== null, 'streamed positions require a live actor');
    const seenAt = frame.seenAt ?? Number.NEGATIVE_INFINITY;
    const earlier = this.coming.filter(
      (other) => (other.seenAt ?? seenAt) < seenAt
    );
    this.coming = [...earlier, frame].slice(-MOST_COMING);
  }

  receive(message: Message): void {
    if (
      !SimulationStateChanged.is(message) &&
      !SimulationInputRelayed.is(message)
    )
      return;
    if (
      message.payload.epoch !== this.options.generation() ||
      !this.options.isReady()
    )
      return;
    this.open();
    this.post(message, Math.ceil(this.replica.sampledTick() ?? 0));
  }

  send(message: Message): string | null {
    if (this.actor && SubmitSimulationInput.is(message))
      this.post(message, message.payload.tick);
    const sent = this.options.send(message);
    if (sent === null) this.reset();
    return sent;
  }

  private post(message: Message | null, target: number): void {
    assert.nonNegativeInteger(
      target,
      'simulation target must be a nonnegative tick'
    );
    const epoch = this.options.generation();
    if (epoch === undefined) return;
    const actor = this.actor;
    const snapshot = message?.type === SimulationStateChanged.type;
    const watching = this.options.watching();
    const work: SimulationWork = {
      epoch,
      message,
      target,
      at: this.options.clock.now(),
      watching,
      ...(!watching &&
        actor && {
          player: {
            input: this.replica.playerInput(),
            onDevice: this.options.onDevice === true,
            held: snapshot ? this.replica.heldSides() : [],
          },
        }),
      stream: this.visible,
      ...(this.beat && { beat: this.beat }),
      origin: snapshot
        ? (this.options.origin?.() ?? UNKNOWN_SIMULATION_ORIGIN)
        : UNKNOWN_SIMULATION_ORIGIN,
    };
    if (!actor) return this.apply(work);
    this.pending.add(work);
    if (!message) this.framePending = true;
    actor.ask(work).then(
      (result) => {
        if (!this.pending.delete(work)) return;
        if (!message) this.framePending = false;
        if (result) this.apply(work, result);
        this.options.wake?.();
      },
      () => {
        if (this.actor !== actor) return;
        this.fallback();
        this.options.wake?.();
      }
    );
  }

  private prepare(epoch: string, frame: PreparedSimulation): void {
    if (!this.replica.current(epoch, frame)) return;
    assert.ok(this.actor !== null, 'prepared frames require a live actor');
    this.playerStream = frame.playerErrors !== undefined;
    if (this.visible && frame.position) this.expect(frame.position);
    else {
      this.latest = null;
      this.coming = [];
    }
    this.replica.prepare(frame);
  }

  private apply(work: SimulationWork, frame?: PreparedSimulation): void {
    const { message, epoch, at } = work;
    assert.ok(
      !frame?.position ||
        (frame.position.epoch === epoch &&
          frame.position.revision === frame.revision),
      'streamed position must match its snapshot'
    );
    if (!this.options.isReady() || this.options.generation() !== epoch) return;
    const accepted =
      message &&
      !SubmitSimulationInput.is(message) &&
      this.replica.receive(message, epoch, frame, at);
    if (frame) this.prepare(epoch, frame);
    if (accepted) this.options.accepted?.(message);
  }
}
