import { describe, expect, test } from 'bun:test';
import type { PendingRpc } from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  awaitRpcResponse,
  createRpcIdFactory,
  isLeaderLostError,
  leaderLostError,
  RPC_ERROR_TIMEOUT,
  rehydrateError,
  responseTxId,
  serializeError,
  serializeSql,
  settleRpcResponse,
  untouched,
  wasUntouched,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  isFullStorageError,
  isSqlOwnerWipeWorthyError,
} from '@platform/sql-client-sqlite-web-shared/sql-owner';

describe('web rpc wire format', () => {
  test('a migration that ran out of space still rules out a reset after a worker reply', () => {
    const quota = Object.assign(new Error('No room'), {
      name: 'QuotaExceededError',
    });
    const failed = new Error('migrateLocalSchema failed', { cause: quota });
    const received = rehydrateError(serializeError(failed));
    expect(received.message).toBe(failed.message);
    expect(isFullStorageError(received)).toBe(true);
    expect(isSqlOwnerWipeWorthyError(received)).toBe(false);
  });

  test('serializeSql copies sql + values (CloneSafe wire)', () => {
    const wire = serializeSql({
      sql: 'SELECT ?',
      values: [1, 'a', null],
    });
    expect(wire).toEqual({ sql: 'SELECT ?', values: [1, 'a', null] });
    expect(wire.values).not.toBe([1, 'a', null]);
  });

  test('error serialize / rehydrate preserves name, message, code, stack', () => {
    const original = leaderLostError('gone');
    original.stack = 'stack-line';
    const wire = serializeError(original);
    expect(wire.name).toBe('LeaderLostError');
    expect(wire.code).toBe('E_LEADER_LOST');
    const revived = rehydrateError(wire);
    expect(revived.name).toBe('LeaderLostError');
    expect(revived.message).toBe('gone');
    expect(revived).toMatchObject({ code: 'E_LEADER_LOST' });
    expect(revived.stack).toBe('stack-line');
    expect(isLeaderLostError(revived)).toBe(true);
    expect(wasUntouched(revived)).toBe(false);
  });

  test('an error keeps telling that nothing was carried out', () => {
    const wire = serializeError(untouched(leaderLostError()));
    expect(wasUntouched(rehydrateError(wire))).toBe(true);
    expect(wasUntouched({ wasUntouched: true })).toBe(false);
  });
});

describe('web rpc pending responses', () => {
  test('settleRpcResponse resolves and rejects pending entries', async () => {
    const pending = new Map<string, PendingRpc>();
    const timers = {
      clearTimeout: () => undefined,
    };
    const ok = new Promise<unknown>((resolve, reject) => {
      pending.set('1', { resolve, reject, timerId: 1 });
    });
    const bad = new Promise<unknown>((resolve, reject) => {
      pending.set('2', { resolve, reject, timerId: 2 });
    });
    expect(
      settleRpcResponse(
        pending,
        { id: '1', ok: true, result: { role: 'owner' } },
        timers
      )
    ).toBe(true);
    expect(
      settleRpcResponse(
        pending,
        {
          id: '2',
          ok: false,
          error: { name: 'Error', message: 'nope' },
        },
        timers
      )
    ).toBe(true);
    expect(
      settleRpcResponse(
        pending,
        { id: 'missing', ok: true, result: { txId: 'tx_1' } },
        timers
      )
    ).toBe(false);
    await expect(ok).resolves.toEqual({ role: 'owner' });
    await expect(bad).rejects.toMatchObject({ message: 'nope' });
  });

  test('createRpcIdFactory is monotonic', () => {
    const next = createRpcIdFactory('x');
    expect(next()).toBe('x_1');
    expect(next()).toBe('x_2');
  });
});

describe('responseTxId', () => {
  test('extracts txId only from successful beginTx responses', () => {
    expect(
      responseTxId({
        id: '1',
        ok: true,
        result: { txId: 'tx_1', supportsRunBatch: true },
      })
    ).toBe('tx_1');
    expect(
      responseTxId({
        id: '2',
        ok: false,
        error: { name: 'Error', message: 'failed' },
      })
    ).toBeUndefined();
    expect(
      responseTxId({ id: '3', ok: true, result: [{ txId: 'tx_row' }] })
    ).toBeUndefined();
    expect(responseTxId({ id: '4', ok: true, result: null })).toBeUndefined();
  });
});

describe('web rpc timeouts', () => {
  test('awaitRpcResponse times out with E_TIMEOUT', async () => {
    const pending = new Map<string, PendingRpc>();
    const scheduled: Array<() => void> = [];
    const timers = {
      setTimeout: (fn: () => void, _ms: number) => {
        scheduled.push(fn);
        return 1;
      },
      clearTimeout: () => undefined,
    };
    const promise = awaitRpcResponse({
      id: 't1',
      op: 'query',
      pending,
      timers,
      timeoutMs: 10,
      send: () => undefined,
    });
    expect(pending.has('t1')).toBe(true);
    expect(scheduled).toHaveLength(1);
    scheduled[0]?.();
    await expect(promise).rejects.toMatchObject({
      code: RPC_ERROR_TIMEOUT,
    });
    expect(pending.has('t1')).toBe(false);
  });

  test('awaitRpcResponse cleans pending when send throws', async () => {
    const pending = new Map<string, PendingRpc>();
    let cleared = false;
    const timers = {
      setTimeout: (_fn: () => void) => {
        return 1;
      },
      clearTimeout: () => {
        cleared = true;
      },
    };
    const promise = awaitRpcResponse({
      id: 't2',
      op: 'run',
      pending,
      timers,
      send: () => {
        throw new Error('port closed');
      },
    });
    await expect(promise).rejects.toMatchObject({ message: 'port closed' });
    expect(pending.has('t2')).toBe(false);
    expect(cleared).toBe(true);
  });
});
