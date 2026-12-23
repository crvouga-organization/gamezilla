import type { Findings } from './kept-contracts';
import { breakRule, noFindings } from './kept-contracts';

export const ACCOUNTS = ['amber', 'birch', 'cedar'] as const;
export const JOINT_ACCOUNTS = ['north', 'south'] as const;
export const OPENING_BALANCE = 6;

export type WorkKind = 'transfer' | 'deposit' | 'reserve' | 'abandon';

export type Work = {
  readonly id: string;
  readonly kind: WorkKind;
  readonly source: string | null;
  readonly target: string | null;
  readonly amount: number;
  readonly repeatable: boolean;
};

export type Entry = {
  readonly attempt: string;
  readonly work: string;
  readonly source: string | null;
  readonly target: string | null;
  readonly amount: number;
};

export type Contents = {
  readonly balances: ReadonlyMap<string, number> | null;
  readonly entries: readonly Entry[];
};

export type Answer = 'done' | 'refused' | 'unclear';

export type Rule =
  | 'completely-or-not-at-all'
  | 'acknowledged-is-kept'
  | 'refused-leaves-nothing'
  | 'applied-once'
  | 'rule-over-rows'
  | 'readers-see-committed'
  | 'known-reason'
  | 'next-one-runs';

type Asked = {
  readonly work: Work;
  readonly answers: { readonly answer: Answer; readonly turn: number }[];
  open: number;
};

export type Ledger = {
  readonly asked: Map<string, Asked>;
  readonly kept: Map<string, number>;
  readonly findings: Findings<Rule>;
  turn: number;
};

export function openLedger(): Ledger {
  return { asked: new Map(), kept: new Map(), findings: noFindings(), turn: 0 };
}

export function nextTurn(ledger: Ledger): number {
  ledger.turn += 1;
  return ledger.turn;
}

export function reportBroken(
  { findings }: Ledger,
  rule: Rule,
  evidence: string
): void {
  breakRule(findings, rule, evidence);
}

export function noteAsked(ledger: Ledger, work: Work): void {
  const known = ledger.asked.get(work.id);
  if (known === undefined)
    ledger.asked.set(work.id, { work, answers: [], open: 1 });
  else known.open += 1;
}

export function noteAnswer(ledger: Ledger, work: Work, answer: Answer): void {
  const known = ledger.asked.get(work.id);
  if (known === undefined) return;
  known.open -= 1;
  known.answers.push({ answer, turn: nextTurn(ledger) });
}

function wasDoneBefore({ answers }: Asked, turn: number): boolean {
  return answers.some(
    ({ answer, turn: at }) => answer === 'done' && at <= turn
  );
}

function wasNeverDone({ answers, open }: Asked, turn: number): boolean {
  return (
    open === 0 &&
    answers.every(({ answer, turn: at }) => answer === 'refused' && at <= turn)
  );
}

function balancesFrom(entries: readonly Entry[]): ReadonlyMap<string, number> {
  const balances = new Map<string, number>(
    [...ACCOUNTS, ...JOINT_ACCOUNTS].map((name) => [name, OPENING_BALANCE])
  );
  const move = (name: string | null, by: number): void => {
    if (name !== null) balances.set(name, (balances.get(name) ?? 0) + by);
  };
  for (const { source, target, amount } of entries) {
    move(source, -amount);
    move(target, amount);
  }
  return balances;
}

function judgeBalances(
  ledger: Ledger,
  { balances, entries }: Contents,
  rule: Rule
): void {
  if (balances === null) return;
  const expected = balancesFrom(entries);
  for (const [name, balance] of expected)
    if (balances.get(name) !== balance)
      reportBroken(
        ledger,
        rule,
        `${name} holds ${String(balances.get(name))}, but its entries add up to ${String(balance)}`
      );
}

function judgeJointAccounts(ledger: Ledger, { balances }: Contents): void {
  if (balances === null) return;
  const total = JOINT_ACCOUNTS.reduce(
    (sum, name) => sum + (balances.get(name) ?? 0),
    0
  );
  if (total < 0)
    reportBroken(
      ledger,
      'rule-over-rows',
      `the joint accounts hold ${String(total)} together`
    );
}

function judgeWork(
  ledger: Ledger,
  entries: readonly Entry[],
  since: number
): void {
  const applied = Map.groupBy(entries, ({ work }) => work);
  for (const [id, asked] of ledger.asked) {
    const times = applied.get(id)?.length ?? 0;
    if (times > 1)
      reportBroken(
        ledger,
        'applied-once',
        `${id} has ${String(times)} entries`
      );
    if (times === 0 && wasDoneBefore(asked, since))
      reportBroken(ledger, 'acknowledged-is-kept', `${id} was done, now gone`);
    if (times > 0 && wasNeverDone(asked, since))
      reportBroken(
        ledger,
        'refused-leaves-nothing',
        `${id} was refused and has an entry`
      );
  }
}

function judgeKept(
  ledger: Ledger,
  entries: readonly Entry[],
  since: number
): void {
  const present = new Set(entries.map(({ attempt }) => attempt));
  for (const [attempt, seenAt] of ledger.kept)
    if (seenAt <= since && !present.has(attempt))
      reportBroken(
        ledger,
        'acknowledged-is-kept',
        `${attempt} was committed, now gone`
      );
  const now = ledger.turn;
  for (const attempt of present)
    if (!ledger.kept.has(attempt)) ledger.kept.set(attempt, now);
}

export function judgeCommitted(ledger: Ledger, contents: Contents): void {
  const now = nextTurn(ledger);
  judgeBalances(ledger, contents, 'completely-or-not-at-all');
  judgeJointAccounts(ledger, contents);
  judgeWork(ledger, contents.entries, now);
  judgeKept(ledger, contents.entries, now);
}

export function judgeReader(
  ledger: Ledger,
  contents: Contents,
  since: number
): void {
  judgeBalances(ledger, contents, 'readers-see-committed');
  for (const { work, attempt } of contents.entries)
    if (ledger.asked.get(work)?.work.kind === 'abandon')
      reportBroken(
        ledger,
        'readers-see-committed',
        `a reader saw ${attempt}, which its author never committed`
      );
  judgeWork(ledger, contents.entries, since);
  judgeKept(ledger, contents.entries, since);
}
