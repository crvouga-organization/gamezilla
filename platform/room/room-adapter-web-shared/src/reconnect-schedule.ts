import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';

export type ReconnectScheduleOptions = {
  baseMs: number;
  maxMs: number;
  jitterMs: number;
  timers: Timers;
  random: Random;
  onDue: () => void;
};

const MAX_BACKOFF_DOUBLINGS = 10;

export class ReconnectSchedule {
  private timer: unknown = null;
  private attempt = 0;

  constructor(private readonly options: ReconnectScheduleOptions) {}

  schedule(): void {
    if (this.timer !== null) return;
    const delayMs = this.nextDelayMs();
    assert.nonNegative(
      delayMs,
      'ReconnectSchedule: delayMs must be non-negative'
    );
    this.timer = this.options.timers.setTimeout(() => {
      this.timer = null;
      this.options.onDue();
    }, delayMs);
  }

  cancel(): void {
    assert.nonNegativeInteger(
      this.attempt,
      'ReconnectSchedule: attempt count must be non-negative'
    );
    if (this.timer === null) return;
    this.options.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  reset(): void {
    assert.nonNegativeInteger(
      this.attempt,
      'ReconnectSchedule: attempt count must be non-negative before reset'
    );
    this.attempt = 0;
  }

  private nextDelayMs(): number {
    const { baseMs, maxMs, jitterMs, random } = this.options;
    assert.nonNegativeInteger(
      this.attempt,
      'Reconnect backoff requires a valid attempt count'
    );
    const attempt = this.attempt++;
    const cap = Math.min(
      maxMs,
      baseMs * 2 ** Math.min(attempt, MAX_BACKOFF_DOUBLINGS)
    );
    const jitter = jitterMs > 0 ? Math.floor(random() * jitterMs) : 0;
    return cap + jitter;
  }
}
