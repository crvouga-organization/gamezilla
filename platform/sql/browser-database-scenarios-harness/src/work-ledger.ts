import { assert } from '@platform/assert-shared/singleton';

export type WorkKind =
  | 'save'
  | 'transaction'
  | 'urgent'
  | 'given up'
  | 'broken';

export type Work = {
  readonly id: number;
  readonly page: number;
  readonly kind: WorkKind;
  readonly parts: number;
  readonly askedAt: number;
  answeredAt: number | null;
  isCommitAsked: boolean;
  outcome: 'waiting' | 'saved' | 'failed';
};

export type Loss = {
  readonly from: number;
  until: number | null;
  isCertain: boolean;
};

export type Ledger = {
  readonly works: Work[];
  readonly losses: Loss[];
  turn: number;
};

export type Fate = 'kept' | 'gone' | 'never' | 'unknown';

export function createLedger(): Ledger {
  return { works: [], losses: [], turn: 0 };
}

export function nextTurn(ledger: Ledger): number {
  ledger.turn += 1;
  return ledger.turn;
}

export function askWork(
  ledger: Ledger,
  asked: Pick<Work, 'page' | 'kind' | 'parts'>
): Work {
  const work: Work = {
    ...asked,
    id: ledger.works.length + 1,
    askedAt: nextTurn(ledger),
    answeredAt: null,
    isCommitAsked: false,
    outcome: 'waiting',
  };
  ledger.works.push(work);
  return work;
}

export function answerWork(
  ledger: Ledger,
  work: Work,
  outcome: 'saved' | 'failed'
): void {
  assert.equals(work.outcome, 'waiting', 'work is answered once');
  work.outcome = outcome;
  work.answeredAt = nextTurn(ledger);
}

export function beginLoss(ledger: Ledger): Loss {
  const loss: Loss = {
    from: nextTurn(ledger),
    until: null,
    isCertain: false,
  };
  ledger.losses.push(loss);
  return loss;
}

export function endLoss(ledger: Ledger, loss: Loss, isCertain: boolean): void {
  loss.until ??= nextTurn(ledger);
  loss.isCertain ||= isCertain;
}

export function endLosses(ledger: Ledger): void {
  for (const loss of ledger.losses) endLoss(ledger, loss, false);
}

export function isAnyLossOpen({ losses }: Ledger): boolean {
  return losses.some(({ until }) => until === null);
}

const LEAVES_NOTHING = new Set<WorkKind>(['given up', 'broken']);
const TRANSACTIONS: ReadonlySet<string> = new Set<WorkKind>([
  'transaction',
  'urgent',
]);

export function isTransaction(what: string): boolean {
  return TRANSACTIONS.has(what);
}

export function fateOf({ losses }: Ledger, work: Work): Fate {
  if (LEAVES_NOTHING.has(work.kind)) return 'never';
  const { answeredAt, askedAt, outcome } = work;
  if (outcome !== 'saved' || answeredAt === null) return 'unknown';
  const isGone = losses.some(
    ({ from, until, isCertain }) =>
      isCertain && until !== null && answeredAt < from
  );
  if (isGone) return 'gone';
  return losses.some(({ until }) => until === null || until > askedAt)
    ? 'unknown'
    : 'kept';
}
