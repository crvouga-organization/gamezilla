import { assert } from '@platform/assert-shared/singleton';
import { type ActorRef, openActor } from '@platform/async-shared/actor';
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
import type { SimulationReplica } from './simulation-replica';
import type { ReplicaOptions } from './simulation-replica-options';
import { UNKNOWN_SIMULATION_ORIGIN } from './simulation-replica-origin';

type Options = ReplicaOptions & {
  readonly gameId?: string;
  readonly generation: () => string | undefined;
  readonly isReady: () => boolean;
  readonly accepted?: ((message: Message) => void) | undefined;
};

type Remote = ActorRef<SimulationWork, PreparedSimulation | null, never>;

export class SimulationDispatch {
  private actor: Remote | null = null;
  private readonly pending = new Set<SimulationWork>();
  private framePending = false;
  private disabled = false;

  constructor(
    private readonly options: Options,
    private readonly replica: SimulationReplica
  ) {}

  reset(): void {
    assert.ok(
      this.actor !== null || this.pending.size === 0,
      'pending work requires an actor'
    );
    this.actor?.stop();
    this.actor = null;
    this.pending.clear();
    this.framePending = false;
    this.replica.offload(undefined);
  }

  checkHealth(): void {
    const oldest = this.pending.values().next().value;
    if (oldest && this.options.clock.now() - oldest.at > 500) this.fallback();
  }

  private fallback(): void {
    assert.ok(this.actor !== null, 'fallback requires an active actor');
    const pending = [...this.pending];
    this.reset();
    this.disabled = true;
    for (const queued of pending) this.apply(queued);
  }

  private open(): void {
    assert.ok(
      !this.disabled || this.actor === null,
      'disabled dispatch cannot retain an actor'
    );
    const { gameId, simulation } = this.options;
    if (
      this.disabled ||
      this.actor ||
      !gameId ||
      !['pong', 'light-cycles', 'light-cycles-3', 'light-cycles-4'].includes(
        gameId
      )
    )
      return;
    try {
      const actor = openActor(
        simulationActor(gameId + '-simulation', simulation)
      );
      if (!actor.remote) {
        actor.stop();
        this.disabled = true;
        return;
      }
      this.actor = actor;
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
    const work = {
      epoch,
      message,
      target,
      at: this.options.clock.now(),
      watching: this.options.watching(),
      origin: this.options.origin?.() ?? UNKNOWN_SIMULATION_ORIGIN,
    };
    if (!actor) return this.apply(work);
    this.pending.add(work);
    if (!message) this.framePending = true;
    actor.ask(work).then(
      (result) => {
        if (!this.pending.delete(work)) return;
        if (!message) this.framePending = false;
        if (result) this.apply(work, result);
      },
      () => {
        if (this.actor !== actor) return;
        this.fallback();
      }
    );
  }

  private apply(work: SimulationWork, frame?: PreparedSimulation): void {
    const { message, epoch, at } = work;
    if (!this.options.isReady() || this.options.generation() !== epoch) return;
    const accepted =
      message &&
      !SubmitSimulationInput.is(message) &&
      this.replica.receive(message, epoch, frame, at);
    if (frame) this.replica.prepare(frame);
    if (accepted) this.options.accepted?.(message);
  }
}
