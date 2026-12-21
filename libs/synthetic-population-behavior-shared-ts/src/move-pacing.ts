import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Random } from '@pkgs/uuid-shared-ts/create-id';
import { drawThinkingMs } from './thinking-time';

export class MovePacing {
  private position: string | null = null;
  private moveAt = 0;
  private planned = 0;
  constructor(
    private readonly bounds: { readonly minMs: number; readonly maxMs: number },
    private readonly random: Random,
    private previousMs: number | null
  ) {}
  ready(position: string, nowMs: number): boolean {
    assert.nonEmptyString(position, 'move pacing requires position');
    assert.number(nowMs, 'move pacing requires finite timestamp');
    if (this.position !== position) {
      this.position = position;
      this.planned = drawThinkingMs(this.bounds, this.previousMs, this.random);
      this.moveAt = nowMs + this.planned;
    }
    return nowMs >= this.moveAt;
  }
  moved(): void {
    assert.nonNegative(
      this.planned,
      'planned thinking time must be non-negative'
    );
    this.previousMs = this.planned;
  }
  idle(): void {
    this.position = null;
    assert.equals(this.position, null, 'idle pacing must clear position');
  }
  wakeAt(): number | null {
    return this.position === null ? null : this.moveAt;
  }
}
