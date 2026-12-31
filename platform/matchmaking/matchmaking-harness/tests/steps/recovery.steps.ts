import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  deviceConnected,
  deviceView,
} from '@platform/matchmaking-harness/devices';
import {
  changeRange,
  connection,
  pairUp,
  setAvailable,
  stop,
} from '@platform/matchmaking-harness/matchmaking-actions';
import {
  lastBegin,
  lastOffline,
} from '@platform/matchmaking-harness/matchmaking-requests';
import {
  participantIds,
  privateStatus,
} from '@platform/matchmaking-harness/observations';
import type { CurrentSearch } from '@platform/matchmaking-shared/identity';
import { waitsForMatch } from './matchmaking.steps';
import type { MatchmakingSteps } from './world';
import { Given, repeatFirst, Then, When } from './world';

async function offline(w: MatchmakingSteps, person: string): Promise<void> {
  w.awayViews.set(person, await w.s.read(deviceView, { person }));
  await w.s.apply(connection, { person, connected: false });
}

function awayView(w: MatchmakingSteps, person: string): CurrentSearch | null {
  const known = w.awayViews.get(person);
  if (known === undefined) {
    throw new Error(`${person} has no recorded away view`);
  }
  return known;
}

Given("{actor}'s phone is offline", offline);
When("{actor}'s phone goes offline", offline);
When("{actor}'s phone comes back online", async (w, person: string) =>
  w.s.apply(connection, { person, connected: true })
);
When('{actor} opens matchmaking on another device', async (w, person: string) =>
  w.s.apply(connection, { person, place: 'computer', connected: true })
);
When(
  '{actor} waits for a match with a rating of {int} on another device',
  async (w, person: string, rating: number) =>
    waitsForMatch(w, person, { rating, place: 'computer' })
);
Given('{actor} is waiting again on another device', async (w, person: string) =>
  waitsForMatch(w, person, { place: 'computer' })
);
When('{actor} stops waiting on another device', async (w, person: string) =>
  w.s.apply(stop, { person, place: 'computer' })
);
When('{actor} stops her/his earlier wait', async (w, person: string) =>
  w.s.apply(stop, {
    person,
    participantId: present(
      w.firstWaits.get(person),
      'w.firstWaits.get(person)'
    ),
  })
);
When(
  '{actor} repeats her/his earlier request for a match',
  async (w, person: string) => repeatFirst(w, person, 'begin')
);
When(
  "{actor} tries to stop {actor}'s wait",
  async (w, person: string, owner: string) =>
    w.s.apply(stop, { person, via: 'server', whose: { of: owner, back: 0 } })
);
When(
  "{actor} tries to widen {actor}'s range to {int} points",
  async (w, person: string, owner: string, points: number) =>
    w.s.apply(changeRange, {
      person,
      via: 'server',
      whose: { of: owner, back: 0 },
      range: points,
    })
);
When(
  "{actor} asks to see {actor}'s wait",
  async (w, person: string, owner: string) => {
    const id = present(
      (await w.s.read(participantIds))[owner],
      '(await w.s.read(participantIds))[owner]'
    );
    w.privateStatus = await w.s.read(privateStatus, person, id);
  }
);

Then(
  "{actor}'s other device shows the same wait",
  async (w, person: string) => {
    const view = await w.s.read(deviceView, {
      person,
      place: 'computer',
    });
    expect(view?.participantId).toBe(w.firstWaits.get(person));
  }
);
Then('{actor} has the same wait', async (w, person: string) => {
  const view = await w.s.read(deviceView, { person });
  expect(view?.participantId).toBe(w.firstWaits.get(person));
  expect(view?.result?.status).toBe('waiting');
});
Then(
  "{actor}'s phone shows her/his last known wait",
  async (w, person: string) => {
    const current = await w.s.read(deviceView, { person });
    const known = awayView(w, person);
    expect(current?.participantId).toBe(known?.participantId);
    expect(current?.result).toEqual(known?.result);
  }
);
Then(
  "{actor}'s phone shows her/his last known range",
  async (w, person: string) =>
    expect(await w.s.read(deviceView, { person })).toEqual(awayView(w, person))
);
Then('Alice is told matchmaking needs a connection', async (w) =>
  expect(await w.s.read(lastOffline)).toBe(true)
);
Then('{actor} can wait for a match', async (w, person: string) =>
  expect(await w.s.read(deviceConnected, { person })).toBe(true)
);
Then(
  '{actor} is told her/his earlier wait has ended',
  async (w, person: string) => {
    const id = present(w.firstWaits.get(person), 'w.firstWaits.get(person)');
    expect((await w.s.read(privateStatus, person, id))?.status).not.toBe(
      'waiting'
    );
  }
);
Then('Bob is told no wait is available to her/him', (w) => {
  expect(w.privateStatus).toBeNull();
});

Given(
  "{actor}'s phone was offline when she/he was matched with {actor}",
  async (w, person: string, other: string) => {
    await waitsForMatch(w, person, { rating: 1000, range: 200 });
    await waitsForMatch(w, other, { rating: 1050, range: 200 });
    await offline(w, person);
    await w.s.apply(pairUp, 0);
  }
);
Given(
  "{actor}'s phone was offline when she/he stopped waiting on another device",
  async (w, person: string) => {
    await waitsForMatch(w, person);
    await offline(w, person);
    await w.s.apply(stop, { person, place: 'computer' });
  }
);
Given(
  '{actor} asked for a match while her/his phone was offline',
  async (w, person: string) => {
    await offline(w, person);
    await waitsForMatch(w, person);
  }
);
Given(
  '{actor} asked to stop waiting while her/his phone was offline',
  async (w, person: string) => {
    await waitsForMatch(w, person);
    await offline(w, person);
    await w.s.apply(stop, { person });
  }
);

When('{actor} becomes unavailable for a match', async (w, person: string) =>
  w.s.apply(setAvailable, { person, available: false })
);
When('{actor} becomes available for a match again', async (w, person: string) =>
  w.s.apply(setAvailable, { person, available: true })
);
Given('{actor} is available for a match( again)', async (w, person: string) =>
  w.s.apply(setAvailable, { person, available: true })
);
Given('{actor} is unavailable for a match', async (w, person: string) =>
  w.s.apply(setAvailable, { person, available: false })
);
Given(
  '{actor} was waiting but is unavailable for a match',
  async (w, person: string) => {
    await waitsForMatch(w, person);
    await w.s.apply(setAvailable, { person, available: false });
  }
);
Given(
  "{actor}'s earlier wait ended when she/he became unavailable",
  async (w, person: string) => {
    await waitsForMatch(w, person);
    await w.s.apply(setAvailable, { person, available: false });
  }
);
Then('Alice is told she/he is unavailable for a match', async (w) =>
  expect((await w.s.read(lastBegin))?.outcome).toBe('unavailable')
);
