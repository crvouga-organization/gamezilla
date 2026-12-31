import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createEngineBlobs,
  type EngineBlobRuntime,
} from '@platform/sync-engine-snapshots-client/engine-blobs';

const notAsked = () => Promise.reject(new Error('uploads ask nothing here'));

const db: SqlClient = {
  connect: notAsked,
  disconnect: notAsked,
  query: notAsked,
  run: notAsked,
  transaction: notAsked,
  prepare: () => {
    throw new Error('uploads prepare nothing here');
  },
};

function openUploads(failures: readonly Error[] = []) {
  const { timers } = createHarnessClock();
  const happened: string[] = [];
  const left = [...failures];
  const note = (what: string) => () => void happened.push(what);
  const runtime: EngineBlobRuntime = {
    api: { put: () => Promise.reject(new Error('nothing is attached here')) },
    start: note('started'),
    stop: async () => note('stopped')(),
    wake: note('woken'),
    release: async (ids) => note(`released ${ids.join(' ')}`)(),
    markInterrupted: async (ids) => note(`interrupted ${ids.join(' ')}`)(),
  };
  const uploads = createEngineBlobs(
    {
      db,
      transport: undefined,
      bus: { emit: () => undefined, subscribe: () => () => undefined },
      uploadQueue: { wake: () => undefined, rejectLocally: async () => {} },
      timers,
      now: () => 0,
      createId: () => 'blob',
      onError: (error) => void happened.push(String(error)),
    },
    async () => {
      const failure = left.shift();
      if (failure !== undefined) throw failure;
      return { createBlobRuntime: () => runtime };
    }
  );
  return { uploads, happened };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

test('uploads start once their code has arrived, and a later wake reaches them', async () => {
  const { uploads, happened } = openUploads();
  uploads.start();
  uploads.wake();
  await settle();
  uploads.wake();
  await uploads.release(['a', 'b']);
  await uploads.markInterrupted(['c']);
  await uploads.stop();
  expect(happened).toEqual([
    'started',
    'started',
    'woken',
    'released a b',
    'interrupted c',
    'stopped',
  ]);
});

test('uploads stopped before their code arrived never start', async () => {
  const { uploads, happened } = openUploads();
  uploads.start();
  await uploads.stop();
  await settle();
  uploads.wake();
  expect(happened).toEqual(['woken']);
});

test('uploads whose code could not be downloaded try again when they are woken', async () => {
  const { uploads, happened } = openUploads([new Error('offline')]);
  uploads.wake();
  await settle();
  expect(happened).toEqual([]);
  uploads.start();
  await settle();
  expect(happened).toEqual(['Error: offline']);
  uploads.wake();
  await settle();
  expect(happened).toEqual(['Error: offline', 'started']);
});

test('an upload cut off before its code could be downloaded reports why and lets the caller go on', async () => {
  const { uploads, happened } = openUploads([new Error('offline')]);
  await uploads.markInterrupted(['a']);
  expect(happened).toEqual(['Error: offline']);
  await uploads.markInterrupted(['a']);
  expect(happened).toEqual(['Error: offline', 'interrupted a']);
});
