import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';

export class RetrySchedule {
  private pending: unknown = null;

  constructor(
    private readonly timers: Timers,
    private readonly run: () => void
  ) {}

  arm(delayMs: number): void {
    assert.nonNegative(delayMs, 'retry schedule delay must be non-negative');
    if (this.pending !== null) return;
    this.pending = this.timers.setTimeout(() => {
      this.pending = null;
      this.run();
    }, delayMs);
  }

  cancel(): void {
    this.timers.clearTimeout(this.pending);
    this.pending = null;
    assert.equals(
      this.pending,
      null,
      'retry schedule timer must be cleared on cancel'
    );
  }
}
