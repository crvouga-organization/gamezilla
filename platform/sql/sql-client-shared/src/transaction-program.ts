import type { SqlClient } from './interface';

// A missing program is reported only before execution. Any error after dispatch
// must abort the owner's transaction and must never cause a local retry.
export type TransactionProgram = {
  readonly module: string;
  readonly input: unknown;
};
export type ProgramResult = Readonly<Record<string, unknown>>;
export type ProgramRunner = (
  program: TransactionProgram
) => Promise<ProgramResult | null>;
export const transactionPrograms = new WeakMap<SqlClient, ProgramRunner>();
