import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';

export class TimerLoop {
  private handle: unknown;
  constructor(
    private readonly timers: Timers,
    private readonly run: () => Promise<void>
  ) {}
  arm(delayMs: number): void {
    assert.nonNegative(delayMs, 'timer loop delayMs must be non-negative');
    this.cancel();
    this.handle = this.timers.setTimeout(() => {
      void this.run();
    }, delayMs);
  }
  cancel(): void {
    this.timers.clearTimeout(this.handle);
    this.handle = undefined;
    assert.equals(
      this.handle,
      undefined,
      'timer loop handle must be cleared on cancel'
    );
  }
}
