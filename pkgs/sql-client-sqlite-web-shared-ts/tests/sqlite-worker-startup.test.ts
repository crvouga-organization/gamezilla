import { expect, test } from 'bun:test';
import type { SqliteWorkerPort } from '@pkgs/sql-client-sqlite-web-shared-ts/protocol';
import { attachInitializingSqliteWorkerHost } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-startup';

// regression: sqlite-worker-initialization-rejection-hides-cause
test('an early open receives the WASM initialization error instead of timing out', async () => {
  const responses: unknown[] = [];
  const answered = Promise.withResolvers<undefined>();
  const port: SqliteWorkerPort = {
    onmessage: null,
    postMessage: (message) => {
      responses.push(message);
      answered.resolve(undefined);
    },
  };
  const error = new TypeError('Failed to fetch sqlite3.wasm');
  attachInitializingSqliteWorkerHost(port, () => Promise.reject(error));
  port.onmessage?.(
    new MessageEvent('message', {
      data: { id: 'open_1', op: 'open', args: { dbName: 'user_a' } },
    })
  );
  await answered.promise;
  expect(responses).toHaveLength(1);
  const reply = responses[0];
  expect(typeof reply === 'object' && reply !== null).toBe(true);
  if (typeof reply === 'object' && reply !== null) {
    expect(Reflect.get(reply, 'id')).toBe('open_1');
    expect(Reflect.get(reply, 'ok')).toBe(false);
    const replyError: unknown = Reflect.get(reply, 'error');
    expect(typeof replyError === 'object' && replyError !== null).toBe(true);
    if (typeof replyError === 'object' && replyError !== null) {
      expect(Reflect.get(replyError, 'name')).toBe('TypeError');
      expect(Reflect.get(replyError, 'message')).toBe(
        'Failed to fetch sqlite3.wasm'
      );
    }
  }
});
