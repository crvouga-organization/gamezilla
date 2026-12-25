import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const WINDOW = 32;
const STALE_MS = 1000;

export class SimulationAuthorityClock {
  private readonly offsets = new Float64Array(WINDOW);
  private readonly intervalMs: number;
  private count = 0;
  private next = 0;
  private baseMs = 0;
  private arrivedAt = Number.NaN;

  constructor(tickRate: number) {
    assert.positive(tickRate, 'authority clock tick rate must be positive');
    this.intervalMs = 1000 / tickRate;
  }

  arrive(tick: number, atMs: number): void {
    assert.nonNegative(tick, 'authority clock tick must be nonnegative');
    assert.number(atMs, 'authority clock arrival timestamp must be finite');
    if (atMs - this.arrivedAt > STALE_MS) this.restart();
    this.arrivedAt = atMs;
    this.offsets[this.next] = atMs - tick * this.intervalMs;
    this.next = (this.next + 1) % WINDOW;
    this.count = Math.min(WINDOW, this.count + 1);
    let earliest = Number.POSITIVE_INFINITY;
    for (let index = 0; index < this.count; index++)
      earliest = Math.min(earliest, this.offsets[index] ?? earliest);
    this.baseMs = earliest;
  }

  started(): boolean {
    return this.count > 0;
  }

  tick(nowMs: number): number {
    assert.positive(
      this.intervalMs,
      'authority clock interval must be positive'
    );
    return (nowMs - this.baseMs) / this.intervalMs;
  }

  reset(): void {
    this.restart();
    this.arrivedAt = Number.NaN;
    assert.equals(this.count, 0, 'authority clock count must reset to zero');
  }

  private restart(): void {
    assert.positive(
      this.intervalMs,
      'authority clock interval must remain positive'
    );
    this.count = 0;
    this.next = 0;
  }
}
