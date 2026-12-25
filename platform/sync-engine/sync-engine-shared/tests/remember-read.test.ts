// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';

const isText = (value: unknown): value is string => typeof value === 'string';

// regression: shared-read-failure-unhandled
test('a shared read that fails before anybody waits for it is left to those who do', async () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', note);
  try {
    const tx = attachRequestReadScope({});
    const refused = new Error('current transaction is aborted');
    let loads = 0;
    const read = () =>
      rememberRead(
        tx,
        'profile',
        () => {
          loads += 1;
          return Promise.reject(refused);
        },
        isText
      );
    void read();
    void read();
    await Bun.sleep(0);
    expect(unhandled).toEqual([]);
    await expect(read()).rejects.toBe(refused);
    expect(loads).toBe(1);
  } finally {
    process.off('unhandledRejection', note);
  }
});
