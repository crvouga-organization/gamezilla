import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Attempt, Table } from './table';

export const PROVEN = {
  severity: 'critical',
  guarantee: 'safety',
  trust: 'proven',
} as const;
export const PROVISIONAL = { ...PROVEN, trust: 'provisional' } as const;

type Claim = Pick<
  SystemInvariant<Table>,
  'id' | 'contract' | 'basis' | 'evidence' | 'severity' | 'guarantee' | 'trust'
> & { readonly check: (table: Table) => void };

export function tableInvariant({
  check,
  ...claim
}: Claim): SystemInvariant<Table> {
  return {
    ...claim,
    domain: 'gameplay',
    scope: 'one game, everyone seated at it and one person watching',
    timing: 'step',
    needs: [],
    check: ({ surface }) => check(surface),
  };
}

export function told(attempt: Attempt): string {
  return `${attempt.kind}: ${attempt.text} was ${attempt.accepted ? 'accepted' : `refused (${attempt.reason})`}`;
}

export function mustRefuse(table: Table, kinds: readonly string[]): void {
  for (const attempt of table.attempts)
    if (
      kinds.includes(attempt.kind) &&
      attempt.expected === 'refused' &&
      attempt.accepted
    )
      throw new BrokenContract(
        'an attempt the rules forbid was accepted',
        told(attempt)
      );
}

export function mustAccept(table: Table, kinds: readonly string[]): void {
  for (const attempt of table.attempts)
    if (
      kinds.includes(attempt.kind) &&
      attempt.expected === 'accepted' &&
      !attempt.accepted
    )
      throw new BrokenContract('an offered move was refused', told(attempt));
}
