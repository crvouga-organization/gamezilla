import { afterEach, describe, expect, test } from 'bun:test';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import {
  onlineNow,
  onlineNowResultSchema,
} from '@product/observatory-shared/online-now-query';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { engineSlot, okValue } from './observatory-engine';

const slot = engineSlot();

afterEach(() => slot.disposeAll());

const BROWSING = { place: 'spaces', activity: 'browsing', game: null } as const;

async function openWithTwoOnline() {
  const engine = await slot.open({
    caller: 'granted',
  });
  const person = { accountId: 'acc-bob', deviceId: 'dev-bob' };
  const opponent = { accountId: 'acc-cedar', deviceId: 'dev-cedar' };
  await engine.live.heartbeat(person, BROWSING);
  await engine.live.heartbeat(opponent, {
    place: 'space',
    activity: 'playing',
    game: 'Connect Four',
  });
  return { engine, person, opponent };
}

async function entriesFor() {
  const response = await slot.current().ask(onlineNow.name, {});
  return onlineNowResultSchema.parse(okValue(response)).entries;
}

describe('observatory.onlineNow, whoever is online now', () => {
  test('lists both sessions with their current activity', async () => {
    const { person, opponent } = await openWithTwoOnline();
    const entries = await entriesFor();
    expect(entries.map((entry) => entry.accountId).sort()).toEqual(
      [person.accountId, opponent.accountId].sort()
    );
    expect(
      entries.find((entry) => entry.accountId === opponent.accountId)
    ).toMatchObject({
      activity: 'playing',
      game: 'Connect Four',
    });
  });

  test('closing the app or going quiet ends being online now', async () => {
    const { person, opponent } = await openWithTwoOnline();
    await slot.current().live.end(person);
    expect((await entriesFor()).map((e) => e.accountId)).toEqual([
      opponent.accountId,
    ]);
    slot.current().clock.advance(LIVE_ONLINE_WINDOW_MS + 1);
    expect(await entriesFor()).toEqual([]);
  });
});

describe('observatory.onlineNow, what a read is answered from', () => {
  test('a read is answered from the same server clock the engine injects, never the wall', async () => {
    await openWithTwoOnline();
    const before = await slot.current().ask(onlineNow.name, {});
    slot.current().clock.advance(LIVE_ONLINE_WINDOW_MS - 1);
    const stillThere = await entriesFor();
    expect(before.status).toBe('ok');
    expect(stillThere).toHaveLength(2);
  });

  test('the answer declares the tables it read, so presence changes wake it', async () => {
    await openWithTwoOnline();
    const response = await slot.current().ask(onlineNow.name, {});
    if (response.status !== 'ok' || !('result' in response))
      throw new Error('no answer');
    expect(response.result.sources).toContain('population_live_sessions');
  });

  test('the sub registers the query so the engine serves it', () => {
    expect(OBSERVATORY_SUB.queries).toContain(onlineNow);
  });
});
