import { afterEach, describe, expect, test } from 'bun:test';
import {
  type LiveSessionResult,
  liveSession,
  liveSessionResultSchema,
} from '@libs/observatory-shared-ts/live-session-query';
import {
  type AppPermission,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { type Caller, engineSlot, okValue } from './observatory-engine';

const slot = engineSlot();

afterEach(() => slot.disposeAll());

const BROWSING = { place: 'spaces', activity: 'browsing', game: null } as const;
const BOB = { accountId: 'acc-bob', deviceId: 'dev-bob' };

async function openWatching(
  caller: Caller = 'granted',
  permissions?: readonly AppPermission[]
) {
  const engine = await slot.open({
    caller,
    ...(permissions === undefined ? {} : { permissions }),
  });
  await engine.live.heartbeat(BOB, BROWSING);
  const rows = await engine.db.query(
    sql<{ id: string }>`SELECT id FROM population_live_sessions`
  );
  const [row] = rows;
  if (row === undefined) throw new Error('the heartbeat opened no session');
  return { sessionId: row.id };
}

async function watch(sessionId: string) {
  const submitted = await slot.current().submit(sessionId);
  await slot.current().settle();
  return {
    ...submitted,
    outcome:
      submitted.refused === null
        ? await slot.current().outcomeOf(submitted.mutationId)
        : null,
  };
}

async function sessionRead(sessionId: string): Promise<LiveSessionResult> {
  const response = await slot.current().ask(liveSession.name, { sessionId });
  return liveSessionResultSchema.parse(okValue(response));
}

test('an authorized operator sees the observed session’s public place', async () => {
  const { sessionId } = await openWatching();
  await watch(sessionId);
  expect(await sessionRead(sessionId)).toMatchObject({
    online: true,
    entry: { place: 'spaces' },
  });
});

describe('observatory.watchLiveSession, availability and validation', () => {
  test('watching someone who is no longer online now says so', async () => {
    const { sessionId } = await openWatching();
    await slot.current().live.end(BOB);
    const result = await watch(sessionId);
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { online: false },
    });
    expect(await sessionRead(sessionId)).toEqual({ online: false });
  });

  test('a malformed session is refused before anything is accepted', async () => {
    await openWatching();
    const result = await slot.current().submit('not-a-session');
    expect(result.refused?.code).toBe('INVALID_ARGS');
  });
});

describe('observatory.watchLiveSession, anyone else', () => {
  test.each(['denied', 'anonymous'] as const)(
    'a %s caller is refused at acceptance: nothing is watched, recorded or told',
    async (caller) => {
      const { sessionId } = await openWatching(caller);
      const result = await watch(sessionId);
      expect(result.refused).not.toBeNull();
      expect(result.outcome).toBeNull();
      expect(await slot.current().live.heartbeat(BOB, BROWSING)).toEqual({
        watched: false,
      });
    }
  );
});

test('an operator who may only view the list cannot start a watch', async () => {
  const { sessionId } = await openWatching('granted', [
    PERMISSION.observatoryView,
  ]);
  const result = await watch(sessionId);
  expect(result.refused).not.toBeNull();
  expect(await slot.current().live.heartbeat(BOB, BROWSING)).toEqual({
    watched: false,
  });
});
