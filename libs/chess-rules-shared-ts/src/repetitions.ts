import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { positionPartOf } from '@pkgs/chess-rules-shared-ts/fen';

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
