import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { Contents, Entry, Work } from './transaction-ledger';

export type BalanceRow = { readonly name: string; readonly balance: number };
export type EntryRow = Entry;

export class WorkRefused extends Error {
  constructor(reason: string) {
    assert.nonEmptyString(reason, 'a refusal has a reason');
    super(reason);
    this.name = 'WorkRefused';
  }
}

export type HowToCommit = 'plain' | 'early-begin' | 'early-commit';

export function modeOf(how: HowToCommit): SqlTransactionMode | undefined {
  return how === 'plain' ? undefined : 'serializable-pipelined-begin';
}

async function balanceOf(tx: SqlClient, name: string): Promise<number> {
  const [row] = await tx.query(
    sql<BalanceRow>`SELECT name, balance FROM accounts WHERE name = ${name}`
  );
  if (row === undefined) throw new WorkRefused(`${name} is not an account`);
  return row.balance;
}

async function assertCovered(tx: SqlClient, amount: number): Promise<void> {
  const rows = await tx.query(
    sql<BalanceRow>`SELECT name, balance FROM accounts WHERE joint = 1`
  );
  const total = rows.reduce((sum, { balance }) => sum + balance, 0);
  if (total < amount) throw new WorkRefused('the joint accounts lack money');
}

async function finish(
  tx: SqlClient,
  last: Sql<unknown>,
  how: HowToCommit
): Promise<void> {
  const answered = tx.run(last);
  if (how === 'early-commit') schedulePipelinedCommit(tx);
  await answered;
}

export async function carryOut(
  tx: SqlClient,
  { id, kind, source, target, amount, repeatable }: Work,
  { attempt, how }: { readonly attempt: string; readonly how: HowToCommit }
): Promise<void> {
  if (repeatable) {
    const recorded = await tx.query(
      sql<{ attempt: string }>`SELECT attempt FROM entries WHERE work = ${id}`
    );
    if (recorded.length > 0) return;
  }
  if (kind === 'reserve') await assertCovered(tx, amount);
  if (target !== null) {
    const balance = await balanceOf(tx, target);
    await tx.run(
      sql`UPDATE accounts SET balance = ${balance + amount} WHERE name = ${target}`
    );
  }
  if (source !== null) {
    const balance = await balanceOf(tx, source);
    await tx.run(
      sql`UPDATE accounts SET balance = ${balance - amount} WHERE name = ${source}`
    );
  }
  const entry = sql`INSERT INTO entries (attempt, work, source, target, amount) VALUES (${attempt}, ${id}, ${source}, ${target}, ${amount})`;
  if (kind !== 'abandon') return finish(tx, entry, how);
  await tx.run(entry);
  throw new WorkRefused('its author changed their mind');
}

function balancesIn(rows: readonly BalanceRow[]): ReadonlyMap<string, number> {
  return new Map(rows.map(({ name, balance }) => [name, balance]));
}

export function contentsOf(
  balances: readonly BalanceRow[] | null,
  entries: readonly EntryRow[]
): Contents {
  return {
    balances: balances === null ? null : balancesIn(balances),
    entries,
  };
}

export function readSnapshot(client: SqlClient): Promise<Contents> {
  return client.transaction(async (tx) => {
    const balances = await tx.query(
      sql<BalanceRow>`SELECT name, balance FROM accounts`
    );
    const entries = await tx.query(
      sql<EntryRow>`SELECT attempt, work, source, target, amount FROM entries`
    );
    return contentsOf(balances, entries);
  }, 'read-only-snapshot');
}

export async function readPlainly(client: SqlClient): Promise<Contents> {
  const [entries] = await Promise.all([
    client.query(
      sql<EntryRow>`SELECT attempt, work, source, target, amount FROM entries`
    ),
    client.query(sql<BalanceRow>`SELECT name, balance FROM accounts`),
  ]);
  return contentsOf(null, entries);
}
