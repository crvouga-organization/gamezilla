import { expect, test } from 'bun:test';
import { UserObservatory } from '@product/observatory-server/user-observatory';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { observatoryFixture } from './observatory-fixture';

const BROWSING = { place: 'spaces', activity: 'browsing', game: null } as const;

async function liveFixture() {
  const f = await observatoryFixture();
  const live = new UserObservatory(f.db, f.ports);
  const person = { accountId: f.createId(), deviceId: f.createId() };
  const opponent = { accountId: f.createId(), deviceId: f.createId() };
  return { f, live, person, opponent };
}

test('closing the app or going quiet ends being online now', async () => {
  const { f, live, person, opponent } = await liveFixture();
  try {
    await live.heartbeat(person, BROWSING);
    await live.heartbeat(opponent, BROWSING);
    await live.end(person);
    expect((await f.onlineNow()).map((entry) => entry.accountId)).toEqual([
      opponent.accountId,
    ]);
    f.clock.advance(LIVE_ONLINE_WINDOW_MS + 1);
    expect(await f.onlineNow()).toEqual([]);
    expect(f.notices().filter((n) => n === 'presence').length).toBe(3);
    await live.heartbeat(person, BROWSING);
    expect((await f.onlineNow()).map((entry) => entry.accountId)).toEqual([
      person.accountId,
    ]);
  } finally {
    await f.db.disconnect();
  }
});
