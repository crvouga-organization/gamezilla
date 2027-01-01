import { expect, test } from 'bun:test';
import type { MutationUploadRow } from '@platform/sync-engine-client/mutation-upload-queue';
import { interruptedOnFailure } from '@platform/sync-engine-client/transport-listeners';

function row(id: string): MutationUploadRow {
  return {
    id,
    name: 'save',
    args: '{}',
    clientId: 'client',
    seq: 1,
    createdAt: '2026-10-30T00:00:00.000Z',
    originTraceparent: null,
  };
}

const rows = [row('a'), row('b')];

function run(online: boolean, failing: boolean) {
  const marked: string[][] = [];
  const post = interruptedOnFailure(
    async () => {
      if (failing) throw new Error('503');
      return { ok: true, serverTimeMs: 0, ackSeq: 0, verdicts: [] };
    },
    {
      isOnline: () => online,
      markInterrupted: async (ids) => {
        marked.push([...ids]);
      },
    }
  );
  return { marked, result: post(rows) };
}

test('a failed send marks the files of its requests as interrupted and rethrows', async () => {
  const { marked, result } = run(true, true);
  await expect(result).rejects.toThrow('503');
  expect(marked).toEqual([['a', 'b']]);
});

test('a failure while the device is offline marks nothing', async () => {
  const { marked, result } = run(false, true);
  await expect(result).rejects.toThrow('503');
  expect(marked).toEqual([]);
});

test('a send that succeeds marks nothing', async () => {
  const { marked, result } = run(true, false);
  await result;
  expect(marked).toEqual([]);
});

test('an aborted send that fails after reconnect leaves files alone', async () => {
  const controller = new AbortController();
  const response = Promise.withResolvers<unknown>();
  const marked: string[][] = [];
  const post = interruptedOnFailure(() => response.promise, {
    isOnline: () => true,
    markInterrupted: async (ids) => {
      marked.push([...ids]);
    },
  });
  const result = post(rows, controller.signal);
  controller.abort();
  response.reject(controller.signal.reason);
  await expect(result).rejects.toBe(controller.signal.reason);
  expect(marked).toEqual([]);
});
