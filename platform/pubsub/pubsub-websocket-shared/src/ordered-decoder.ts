import { assert } from '@platform/assert-shared/singleton';
import {
  type ActorDefinition,
  type ActorRef,
  openActor,
} from '@platform/async-shared/actor';
import type { Timers } from '@platform/clock-shared/types';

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
    assert.ok(
      this.pending.length < MAX_BACKLOG,
      'decoder queue must have space'
    );
    if (this.pending.length) {
      this.pending.push({ raw, epoch });
      if (this.pending.length >= MAX_BACKLOG) this.fallback();
      return;
    }
    if (raw.length < BULK_FRAME_LENGTH || this.local)
      return this.deliver(this.decode(raw), epoch);
    this.pending.push({ raw, epoch });
    try {
      this.actor ??= openActor(this.definition);
    } catch {
      return this.fallback();
    }
    if (!this.actor.remote) return this.fallback();
    void this.drain(this.actor);
  }

  stop(): void {
    assert.ok(this.pending.length <= MAX_BACKLOG, 'decoder backlog exceeded');
    this.stopped = true;
    this.pending.length = 0;
    this.release();
  }

  private release(): void {
    if (this.timeout !== undefined) this.timers.clearTimeout(this.timeout);
    this.timeout = undefined;
    this.actor?.stop();
    this.actor = undefined;
    assert.ok(
      this.stopped || this.local,
      'only inactive decoders release workers'
    );
  }

  private async drain(actor: ActorRef<string, T>): Promise<void> {
    assert.ok(
      actor === this.actor,
      'only the current decoder can drain frames'
    );
    for (let i = 0; i < MAX_BACKLOG; i++) {
      const next = this.pending[0];
      if (!next) return;
      const { raw, epoch } = next;
      let value: T;
      if (raw.length < BULK_FRAME_LENGTH) {
        value = this.decode(raw);
      } else {
        this.timeout = this.timers.setTimeout(() => this.fallback(), 1000);
        try {
          value = await actor.ask(raw);
        } catch {
          return this.fallback();
        }
        if (this.stopped || this.local) return;
        this.timers.clearTimeout(this.timeout);
        this.timeout = undefined;
      }
      this.pending.shift();
      if (!this.pending.length) return this.deliver(value, epoch);
      this.deliver(value, epoch);
    }
    if (this.pending.length) this.fallback();
  }

  private fallback(): void {
    if (this.stopped || this.local) return;
    assert.ok(
      this.pending.length <= MAX_BACKLOG,
      'local drain must be bounded'
    );
    this.local = true;
    this.release();
    for (const { raw, epoch } of this.pending.splice(0)) {
      if (this.stopped) return;
      this.deliver(this.decode(raw), epoch);
    }
  }
}
