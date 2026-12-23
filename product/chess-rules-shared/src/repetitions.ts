import { assert } from '@platform/assert-shared/singleton';
import { positionPartOf } from '@platform/chess-rules-shared/fen';

export class Repetitions {
  private readonly visits = new Map<string, number>();
  threefold = false;

  constructor(position: string) {
    this.record(position);
  }

  record(position: string): void {
    this.visit(positionPartOf(position));
  }

  visit(positionPart: string): void {
    assert.nonEmptyString(positionPart, 'chess position must be non-empty');
    const count = (this.visits.get(positionPart) ?? 0) + 1;
    this.visits.set(positionPart, count);
    this.threefold = count >= 3;
  }
}
