import { fieldOf } from './wire-shape.ts';

export type DataOutcome = 'applied' | 'superseded';

const WEB_DEPLOY_EPOCH = 1_000_000_000_000;

export function webDeploySequence(raw: string | undefined): number {
  const run = Number(raw);
  if (
    !/^[1-9][0-9]*$/.test(raw ?? '') ||
    !Number.isSafeInteger(run) ||
    run >= WEB_DEPLOY_EPOCH
  )
    throw new Error(
      'Expected a positive Deploy Web run number within the current release epoch'
    );
  return WEB_DEPLOY_EPOCH + run;
}

export function dataOutputLines(
  outcome: DataOutcome,
  sequence: number
): readonly string[] {
  return [`data=${outcome}`, `sequence=${String(sequence)}`];
}

export function parseClaimRecord(text: string, expected: number): DataOutcome {
  const data: unknown = JSON.parse(text);
  if (fieldOf(data, 'sequence') !== expected)
    throw new Error('Release claim belongs to another deployment');
  const outcome = fieldOf(data, 'outcome');
  if (outcome === 'claimed') return 'applied';
  if (outcome === 'superseded') return outcome;
  throw new Error('Release data claim has no outcome');
}
