import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  ACCOUNTS,
  JOINT_ACCOUNTS,
  OPENING_BALANCE,
} from './transaction-ledger';

export async function createBankTables(client: SqlClient): Promise<void> {
  await client.run(
    sql`CREATE TABLE accounts (name text PRIMARY KEY, joint integer NOT NULL, balance integer NOT NULL, CHECK (joint = 1 OR balance >= 0))`
  );
  await client.run(
    sql`CREATE TABLE entries (attempt text PRIMARY KEY, work text NOT NULL, source text, target text, amount integer NOT NULL)`
  );
  await Promise.all(
    [...ACCOUNTS, ...JOINT_ACCOUNTS].map((name, at) =>
      client.run(
        sql`INSERT INTO accounts (name, joint, balance) VALUES (${name}, ${at < ACCOUNTS.length ? 0 : 1}, ${OPENING_BALANCE})`
      )
    )
  );
}

export async function createOrderTables(client: SqlClient): Promise<void> {
  await client.run(sql`CREATE TABLE orders (id text PRIMARY KEY)`);
  await client.run(
    sql`CREATE TABLE effects (attempt text PRIMARY KEY, event text NOT NULL)`
  );
}

export const PROTECTED_INDEXES: Readonly<Record<string, string>> = {
  ux_notes_title: 'CREATE UNIQUE INDEX ux_notes_title ON notes (title)',
  ix_notes_title: 'CREATE INDEX ix_notes_title ON notes (title, folder)',
  autoidx_notes_0a1b2c3d:
    'CREATE UNIQUE INDEX autoidx_notes_0a1b2c3d ON notes (title, author)',
};

export const NOTES_TABLES: readonly string[] = [
  'CREATE TABLE notes (id text PRIMARY KEY, author text, owner text, folder text, title text)',
  ...Object.values(PROTECTED_INDEXES),
];
