import { assert } from '@platform/assert-shared/singleton';
import { HttpAbortError } from '@platform/http-client-shared/http-abort-error';
import { observeHttpResponse } from './observe-http-response';

type Phase = 'before' | 'after' | 'open';
type Waiter = { readonly phase: Phase; readonly release: () => void };

export class HttpResponseBarrier {
  private phase: Phase = 'before';
  private readonly waiters = new Set<Waiter>();
  private requests = 0;
  private readonly lifetime = new AbortController();
  private onAnswerHeld: (() => void) | undefined;

  constructor(readonly admitted = false) {}

  dispose(): void {
    this.lifetime.abort();
  }

  requestsStarted(): number {
    return this.requests;
  }
  acceptWithoutAnswer(onAnswerHeld?: () => void): void {
    this.changePhase('after', onAnswerHeld);
  }
  release(): void {
    this.changePhase('open');
  }

  cross(
    work: () => Promise<Response>,
    signal: AbortSignal | null
  ): Promise<Response> {
    const caller =
      signal === null
        ? this.lifetime.signal
        : AbortSignal.any([signal, this.lifetime.signal]);
    const response = this.run(work, caller);
    return this.admitted ? observeHttpResponse(response, caller) : response;
  }

  private async run(
    work: () => Promise<Response>,
    signal: AbortSignal
  ): Promise<Response> {
    assert.nonNegativeInteger(
      this.requests,
      'Invalid request count at the response barrier'
    );
    this.requests++;
    await this.wait('before', this.admitted ? this.lifetime.signal : signal);
    if ((!this.admitted && signal.aborted) || this.lifetime.signal.aborted)
      throw new HttpAbortError();
    const response = await work();
    try {
      await this.wait('after', signal);
      return response;
    } catch (error) {
      await response.body?.cancel();
      throw error;
    }
  }

  private wait(phase: Phase, signal: AbortSignal | null): Promise<void> {
    if (signal?.aborted) return Promise.reject(new HttpAbortError());
    if (this.phase !== phase) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const detached = new AbortController();
      const waiter: Waiter = {
        phase,
        release: () => {
          this.waiters.delete(waiter);
          detached.abort();
          resolve();
        },
      };
      this.waiters.add(waiter);
      if (phase === 'after') this.onAnswerHeld?.();
      signal?.addEventListener(
        'abort',
        () => {
          this.waiters.delete(waiter);
          detached.abort();
          reject(new HttpAbortError());
        },
        { once: true, signal: detached.signal }
      );
    });
  }

  private changePhase(phase: Phase, onAnswerHeld?: () => void): void {
    assert.oneOf(
      phase,
      ['before', 'after', 'open'] as const,
      'http response barrier phase must be valid'
    );
    this.phase = phase;
    this.onAnswerHeld = onAnswerHeld;
    for (const waiter of [...this.waiters]) {
      if (waiter.phase !== phase) waiter.release();
    }
  }
}
