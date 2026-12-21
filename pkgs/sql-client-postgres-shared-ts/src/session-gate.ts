import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Client } from './pg-types';
import { PgRollbackError } from './transaction-outcome';

class PgSessionGate {
  private readonly concurrent = new Set<Promise<void>>();
  private barrier: Promise<void> | undefined;
  private failure: Error | undefined;
  private closing: Promise<void> | undefined;

  constructor(private readonly owner: Client) {}

  assertOpen() {
    if (this.closing !== undefined) throw new Error('Postgres session closed');
    if (this.failure) throw this.failure;
  }

  close() {
    assert.defined(this.owner, 'postgres session gate requires client owner');
    this.closing ??= Promise.all([...this.concurrent, this.barrier]).then(() =>
      this.owner.end()
    );
    return this.closing;
  }

  discard(reason?: Error | boolean) {
    assert.ok(
      reason === undefined ||
        typeof reason === 'boolean' ||
        reason instanceof Error,
      'discard reason must be undefined, boolean, or Error'
    );
    if (reason)
      this.failure ??=
        reason instanceof Error
          ? reason
          : new Error('Postgres session discarded');
  }

  private async dispatch<T>(work: () => Promise<T>): Promise<T> {
    if (this.failure) throw this.failure;
    try {
      return await work();
    } catch (error) {
      if (error instanceof PgRollbackError) this.discard(error);
      throw error;
    }
  }

  query<T>(work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      this.assertOpen();
      const pending =
        this.barrier !== undefined
          ? this.barrier.then(() => this.dispatch(work))
          : this.dispatch(work);
      const release = () => {
        this.concurrent.delete(done);
      };
      const done = pending.then(release, release);
      this.concurrent.add(done);
      resolve(pending);
    });
  }

  exclusive<T>(work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      assert.ok(
        typeof work === 'function',
        'exclusive session work must be a function'
      );
      this.assertOpen();
      const previous = [...this.concurrent];
      this.concurrent.clear();
      if (this.barrier !== undefined) previous.push(this.barrier);
      const pending = Promise.all(previous).then(() => this.dispatch(work));
      const release = () => {
        if (this.barrier === done) this.barrier = undefined;
      };
      const done = pending.then(release, release);
      this.barrier = done;
      resolve(pending);
    });
  }

  acquire() {
    const ready = Promise.withResolvers<(reason?: Error | boolean) => void>();
    const held = Promise.withResolvers<undefined>();
    void this.exclusive(() => {
      ready.resolve((reason) => {
        this.discard(reason);
        held.resolve(undefined);
      });
      return held.promise;
    }).catch(ready.reject);
    return ready.promise;
  }
}

const gates = new WeakMap<Client, PgSessionGate>();
export function pgSessionGate(owner: Client) {
  const existing = gates.get(owner);
  if (existing) return existing;
  const gate = new PgSessionGate(owner);
  gates.set(owner, gate);
  return gate;
}
