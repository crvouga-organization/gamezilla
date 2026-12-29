import { expect, test } from 'bun:test';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { MutationUploadRow } from '@platform/sync-engine-client/mutation-upload-queue';
import { MAX_MUTATIONS_BODY_BYTES } from '@platform/sync-engine-shared/v2';
import { SyncHttpPayloadTooLargeError } from '@platform/sync-engine-wire-client/sync-http-payload-too-large-error';
import { applied, drain, queueWith } from './mutation-upload-fixture';

type FirstAnswer = (rows: readonly MutationUploadRow[]) => Promise<unknown>;

async function answersHeard(change: string, first: FirstAnswer) {
  const db = await queueWith([change]);
  const answeredAfter: number[] = [];
  let sent = 0;
  try {
    await drain(
      db,
      async (rows) => {
        sent += 1;
        return sent === 1 ? first(rows) : applied(rows);
      },
      undefined,
      () => answeredAfter.push(sent)
    );
    return { sent, answeredAfter };
  } finally {
    await db.disconnect();
  }
}

test('a verdict of the server is an answer', async () => {
  expect(await answersHeard('{}', async (rows) => applied(rows))).toEqual({
    sent: 1,
    answeredAfter: [1],
  });
});

test('a server that refuses a change as too large has answered', async () => {
  const refused = answersHeard('{}', async () => {
    throw new SyncHttpPayloadTooLargeError(16);
  });
  expect(await refused).toEqual({ sent: 1, answeredAfter: [1] });
});

test('a change that the device refuses by itself was answered by nobody', async () => {
  const huge = JSON.stringify({ text: 'x'.repeat(MAX_MUTATIONS_BODY_BYTES) });
  expect(await answersHeard(huge, async (rows) => applied(rows))).toEqual({
    sent: 0,
    answeredAfter: [],
  });
});

test('a lost answer and an unreadable one count only once the change is sent again', async () => {
  const lost = answersHeard('{}', async () => {
    throw new HttpNetworkError('never answered');
  });
  expect(await lost).toEqual({ sent: 2, answeredAfter: [2] });
  const unreadable = answersHeard('{}', async (rows) => ({
    ...applied(rows),
    verdicts: [],
  }));
  expect(await unreadable).toEqual({ sent: 2, answeredAfter: [2] });
});
