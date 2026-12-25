import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';

type Lease<T> = {
  readonly resource: T;
  readonly release: (reuse: boolean) => void;
};

type Ticket<T> = {
  readonly grant: (lease: Lease<T>) => void;
  readonly fail: (error: Error) => void;
};

type PoolOptions<T> = {
  readonly open: () => T;
  readonly close: (resource: T) => void;
  readonly limit: number;
  readonly timers: Timers;
  readonly idleMs: number;
  readonly backlog: number;
};
export function actorPool<T extends object>(options: PoolOptions<T>) {
  assert.positiveInteger(options.limit, 'actor pool needs at least one slot');
  assert.positiveInteger(options.backlog, 'actor pool needs a finite backlog');
  assert.positiveInteger(
    options.idleMs,
    'actor pool idle time must be positive'
  );
  return new Pool(options);
}

class Pool<T extends object> {
  constructor(private readonly options: PoolOptions<T>) {}
  private readonly idle = new Map<T, unknown>();
  private readonly live = new Set<T>();
  private readonly waiting = new Set<Ticket<T>>();
  private disposed = false;
  private retire(resource: T) {
    if (this.idle.has(resource))
      this.options.timers.clearTimeout(this.idle.get(resource));
    this.idle.delete(resource);
    this.live.delete(resource);
    this.options.close(resource);
  }
  private take() {
    const first = this.idle.keys().next();
    if (!first.done) {
      this.options.timers.clearTimeout(this.idle.get(first.value));
      this.idle.delete(first.value);
      return first.value;
    }
    const resource = this.options.open();
    this.live.add(resource);
    return resource;
  }
  private schedule() {
    for (const next of this.waiting) {
      if (!this.idle.size && this.live.size >= this.options.limit) return;
      this.waiting.delete(next);
      try {
        next.grant(lease(this.take(), this));
      } catch (error) {
        next.fail(
          error instanceof Error ? error : new Error('Actor allocation failed')
        );
      }
    }
  }
  put(resource: T, reuse: boolean) {
    if (!this.live.has(resource)) return;
    if (!reuse) this.retire(resource);
    else
      this.idle.set(
        resource,
        this.options.timers.setTimeout(
          () => this.retire(resource),
          this.options.idleMs
        )
      );
    this.schedule();
  }
  readonly acquire = (signal: AbortSignal) => {
    return new Promise<Lease<T>>((resolve, reject) => {
      signal.throwIfAborted();
      if (this.disposed) throw new Error('Actor pool disposed');
      if (this.waiting.size >= this.options.backlog)
        throw new Error('Actor pool full');
      const detach = () => signal.removeEventListener('abort', abort);
      const ticket: Ticket<T> = {
        grant: (slot) => {
          detach();
          resolve(slot);
        },
        fail: (error) => {
          detach();
          reject(error);
        },
      };
      const abort = () => {
        this.waiting.delete(ticket);
        ticket.fail(new Error('Cancelled waiting for actor'));
      };
      signal.addEventListener('abort', abort, { once: true });
      this.waiting.add(ticket);
      this.schedule();
    });
  };
  dispose() {
    assert.ok(
      this.live.size <= this.options.limit,
      'actor pool exceeded its limit'
    );
    this.disposed = true;
    for (const ticket of this.waiting)
      ticket.fail(new Error('Actor pool disposed'));
    this.waiting.clear();
    for (const resource of this.live) this.retire(resource);
  }
  stats() {
    return {
      live: this.live.size,
      idle: this.idle.size,
      waiting: this.waiting.size,
    };
  }
}

function lease<T>(
  resource: T,
  owner: { put(resource: T, reuse: boolean): void }
): Lease<T> {
  let returned = false;
  return {
    resource,
    release(reuse) {
      if (returned) return;
      returned = true;
      owner.put(resource, reuse);
    },
  };
}
