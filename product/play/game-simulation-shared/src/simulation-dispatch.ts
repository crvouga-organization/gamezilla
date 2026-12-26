import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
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

export class SimulationDispatch {
  private actor: Remote | null = null;
  private readonly pending = new Set<SimulationWork>();
  private framePending = false;
  private disabled = false;
  private latest: SimulationPosition | null = null;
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

  samplePosition(): string | null {
    assert.ok(
      this.latest === null || this.actor !== null,
      'streamed position requires a live actor'
    );
    if (!this.visible) return this.position;
    if (this.actor && this.replica.isPaused())
      return this.replica.confirmedPosition() ?? this.position;
    if (!this.streamed()) {
      const state = this.replica.sample();
      if (state !== null && state !== this.encoded) {
        this.encoded = state;
        this.position = this.options.simulation.codec.encode(state);
      }
    }
    return this.position;
  }

  private streamed(): boolean {
    assert.ok(this.visible, 'streaming requires a visible presentation');
    const frame = this.latest;
    if (!frame) return this.playerStream;
    if (frame.epoch !== this.options.generation()) return true;
    if ((frame.input === undefined) !== this.options.watching()) return false;
    if (frame.input !== undefined) {
      if (this.replica.needsFeedback(frame.input, frame.through ?? frame.tick))
        return false;
      if (frame.tick < (this.replica.sampledTick() ?? 0)) return true;
    }
    this.replica.display(frame);
    this.encoded = null;
    this.position = frame.position;
    return true;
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
        if (
          frame.epoch === this.options.generation() &&
          frame.revision === this.latest?.revision &&
          frame.input === this.latest.input &&
          frame.tick >= this.latest.tick
        ) {
          this.latest = frame;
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
    this.latest = this.visible ? (frame.position ?? null) : null;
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
