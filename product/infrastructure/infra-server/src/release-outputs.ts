import { fieldOf } from './wire-shape.ts';

export type DataOutcome = 'applied' | 'superseded';

export function dataOutputLines(outcome: DataOutcome): readonly string[] {
  return [`data=${outcome}`];
}

export function parseClaimRecord(text: string): DataOutcome {
  const outcome = fieldOf(JSON.parse(text), 'outcome');
  if (outcome === 'claimed') return 'applied';
  if (outcome === 'superseded') return outcome;
  throw new Error(`release data claim has no outcome: ${text.slice(0, 120)}`);
}
