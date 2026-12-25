import {
  type ActorDefinition,
  type ActorRef,
  openActor,
} from '@platform/async-shared/actor';
import type { Timers } from '@platform/clock-shared/types';

// Keep ordinary signals and commands synchronous. Limit the backlog behind a
// cold worker and replay the original strings locally if it stalls or fails.
const BULK_FRAME_LENGTH = 16 * 1024;
const MAX_BACKLOG = 64;

export class OrderedDecoder<T> {
  private actor: ActorRef<string, T> | undefined;
  private readonly pending: { raw: string; epoch: number }[] = [];
  private stopped = false;
  private local = false;
  private timeout: unknown;

  constructor(
    private readonly definition: ActorDefinition<string, T>,
    private readonly decode: (raw: string) => T,
    private readonly deliver: (value: T, epoch: number) => void,
    private readonly timers: Timers
  ) {}

  receive(raw: string, epoch = 0): void {
    if (this.stopped) return;
    if (this.pending.length) {
      this.pending.push({ raw, epoch });
      if (this.pending.length >= MAX_BACKLOG) this.fallback();
      return;
    }
    if (raw.length < BULK_FRAME_LENGTH || this.local)
      return this.deliver(this.decode(raw), epoch);
    this.pending.push({ raw, epoch });
    this.start(raw, epoch);
  }

  stop(): void {
    this.stopped = true;
    this.pending.length = 0;
    this.release();
  }

  private release(): void {
    if (this.timeout !== undefined) this.timers.clearTimeout(this.timeout);
    this.timeout = undefined;
    this.actor?.stop();
    this.actor = undefined;
  }

  private start(raw: string, epoch: number): void {
    try {
      this.actor ??= openActor(this.definition);
    } catch {
      return this.fallback();
    }
    if (!this.actor.remote) return this.fallback();
    this.timeout = this.timers.setTimeout(() => this.fallback(), 1000);
    void this.actor.ask(raw).then(
      (value) => {
        if (this.stopped || this.local) return;
        this.timers.clearTimeout(this.timeout);
        this.timeout = undefined;
        this.pending.shift();
        try {
          this.deliver(value, epoch);
        } finally {
          this.drain();
        }
      },
      () => this.fallback()
    );
  }

  private fallback(): void {
    if (this.stopped || this.local) return;
    this.local = true;
    this.release();
    this.drain();
  }

  private drain(): void {
    while (this.pending.length) {
      const next = this.pending[0];
      if (next === undefined) return;
      const { raw, epoch } = next;
      if (!this.local && raw.length >= BULK_FRAME_LENGTH)
        return this.start(raw, epoch);
      this.pending.shift();
      this.deliver(this.decode(raw), epoch);
    }
  }
}
