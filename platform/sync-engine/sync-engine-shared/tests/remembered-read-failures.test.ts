import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';

const REFUSED = new Error('current transaction is aborted');

const TRANSACTIONS = [
  ['with a read scope', () => attachRequestReadScope({})],
  ['without a read scope', () => ({})],
] as const;

function isRows(value: unknown): value is readonly string[] {
  return Array.isArray(value);
}

function readTwice(tx: object): readonly Promise<readonly string[]>[] {
  const refuse = (): Promise<readonly string[]> => Promise.reject(REFUSED);
  return [
    rememberRead(tx, 'the same rows', refuse, isRows),
    rememberRead(tx, 'the same rows', refuse, isRows),
  ];
}

function untilTheTestRunnerSawUnhandledErrors(): Promise<void> {
  return new Promise((done) => {
    setImmediate(done);
  });
}

test.each(TRANSACTIONS)(
  'in a transaction %s, a failed read nobody waits for has a handler, also when it starts twice',
  async (_kind, open) => {
    expect(readTwice(open())).toHaveLength(2);
    await untilTheTestRunnerSawUnhandledErrors();
  }
);

test.each(TRANSACTIONS)(
  'in a transaction %s, whoever waits for a failed read gets its error',
  async (_kind, open) => {
    const reads = await Promise.allSettled(readTwice(open()));
    expect(reads).toEqual([
      { status: 'rejected', reason: REFUSED },
      { status: 'rejected', reason: REFUSED },
    ]);
  }
);

test('whoever expects other rows than the ones already read is told so', async () => {
  const tx = attachRequestReadScope({});
  const load = (): Promise<readonly string[]> => Promise.resolve(['row']);
  await rememberRead(tx, 'the same rows', load, isRows);
  const isNothing = (value: unknown): value is readonly string[] =>
    value === null;
  await expect(
    rememberRead(tx, 'the same rows', load, isNothing)
  ).rejects.toThrow('remembered read the same rows changed shape');
});
