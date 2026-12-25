import type { Findings } from '@platform/storage-scenarios-harness/kept-contracts';
import {
  breakRule,
  noFindings,
} from '@platform/storage-scenarios-harness/kept-contracts';
import type { Breach, Reading, Registers, Write } from './register-history';
import {
  acknowledge,
  judgeReading,
  nextTurn,
  openRegisters,
} from './register-history';

export const SHELVES = ['shelf/lamp', 'shelf/clock', 'shelf/radio'] as const;
export const JOURNAL = 'shelf/journal';

export type Answer = 'done' | 'refused' | 'unclear';

type ShelfRule =
  | 'whole'
  | 'current'
  | 'refused'
  | 'kept-updates'
  | 'accepted'
  | 'answered';

type Placed = { readonly key: string; readonly write: Write };

export type ShelfLedger = {
  readonly registers: Registers;
  readonly together: (readonly Placed[])[];
  readonly entries: Map<string, Answer>;
  readonly findings: Findings<ShelfRule>;
  journal: readonly string[];
};

export function openShelfLedger(): ShelfLedger {
  return {
    registers: openRegisters(),
    together: [],
    entries: new Map(),
    findings: noFindings(),
    journal: [],
  };
}

export function noteOutcome(
  { registers }: ShelfLedger,
  placed: readonly Placed[],
  answer: Answer
): void {
  for (const { write } of placed) {
    if (answer === 'done') acknowledge(registers, write);
    if (answer === 'refused') write.isRefused = true;
  }
}

function reportBreach({ findings }: ShelfLedger, breach: Breach | null): void {
  if (breach === null) return;
  breakRule(
    findings,
    breach.kind === 'refused' ? 'refused' : 'current',
    breach.evidence
  );
}

export function judgeAnswer(ledger: ShelfLedger, reading: Reading): void {
  reportBreach(ledger, judgeReading(ledger.registers, reading));
}

export type Contents = ReadonlyMap<string, string>;

function readingNow(
  { registers }: ShelfLedger,
  contents: Contents,
  key: string
): Reading {
  const now = nextTurn(registers);
  return { key, value: contents.get(key) ?? null, since: now, until: now };
}

function judgeTogether(ledger: ShelfLedger, contents: Contents): void {
  for (const placed of ledger.together) {
    const isVisible = placed.some(
      ({ key, write }) => contents.get(key) === write.value
    );
    if (!isVisible) continue;
    for (const { write } of placed) acknowledge(ledger.registers, write);
    for (const { key } of placed) {
      const breach = judgeReading(
        ledger.registers,
        readingNow(ledger, contents, key)
      );
      if (breach?.kind === 'outdated')
        breakRule(ledger.findings, 'whole', breach.evidence);
    }
  }
}

function judgeJournal(ledger: ShelfLedger, contents: Contents): void {
  const now = contents.get(JOURNAL)?.split(' ') ?? [];
  const lost = ledger.journal.filter((entry, at) => now[at] !== entry);
  const missing = [...ledger.entries].flatMap(([entry, answer]) =>
    answer === 'done' && !now.includes(entry) ? [entry] : []
  );
  if (lost.length > 0 || missing.length > 0)
    breakRule(
      ledger.findings,
      'kept-updates',
      `the journal lost ${[...lost, ...missing].join(', ')}`
    );
  if (new Set(now).size !== now.length)
    breakRule(
      ledger.findings,
      'kept-updates',
      `the journal has an entry twice: ${now.join(' ')}`
    );
  const refused = now.filter(
    (entry) => ledger.entries.get(entry) === 'refused'
  );
  if (refused.length > 0)
    breakRule(
      ledger.findings,
      'refused',
      `the journal has ${refused.join(', ')}, which was refused`
    );
  ledger.journal = now;
}

export function judgeContents(ledger: ShelfLedger, contents: Contents): void {
  judgeTogether(ledger, contents);
  for (const key of SHELVES)
    judgeAnswer(ledger, readingNow(ledger, contents, key));
  judgeJournal(ledger, contents);
}
