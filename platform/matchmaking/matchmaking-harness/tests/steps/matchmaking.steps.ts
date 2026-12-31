import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { NameAttr, RatingAttr } from '@platform/matchmaking-harness/attrs';
import {
  changeRange,
  pairUp,
  stop,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import {
  lastBegin,
  lastLeave,
  lastUpdate,
} from '@platform/matchmaking-harness/matchmaking-requests';
import {
  participantIds,
  statusOf,
} from '@platform/matchmaking-harness/observations';
import {
  expectLeave,
  expectStatus,
  expectUpdate,
} from '@platform/matchmaking-harness/result-guards';
import type {
  LeaveResult,
  StatusResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { MatchmakingSteps } from './world';
import { Given, Then, When } from './world';

const DEFAULT_RATING = 1500;
const DEFAULT_RANGE = 50;

export async function waitsForMatch(
  w: MatchmakingSteps,
  person: string,
  opts: {
    readonly rating?: number;
    readonly range?: number;
    readonly place?: string;
    readonly groupSize?: number;
    readonly pool?: string;
  } = {}
): Promise<void> {
  await w.s.apply(wait, {
    ...opts,
    person,
    rating: opts.rating ?? DEFAULT_RATING,
    range: opts.range ?? DEFAULT_RANGE,
  });
  const id = (await w.s.read(participantIds))[person];
  if (id !== undefined && !w.firstWaits.has(person))
    w.firstWaits.set(person, id);
}

export async function standing(
  w: MatchmakingSteps,
  person: string
): Promise<StatusResult | null> {
  return expectStatus(await w.s.read(statusOf, person));
}

export async function expectMatchedWith(
  w: MatchmakingSteps,
  person: string,
  other: string
): Promise<void> {
  const seen = await standing(w, person);
  expect(seen?.status).toBe('matched');
  if (seen?.status !== 'matched') return;
  const otherWait = (await w.s.read(participantIds))[other];
  expect(seen.peers.map((p) => p.participantId)).toEqual([
    present(otherWait, 'the other wait'),
  ]);
}

async function leaveResult(
  w: MatchmakingSteps,
  person: string
): Promise<LeaveResult> {
  return expectLeave(await w.s.read(lastLeave, person));
}

async function updateResult(
  w: MatchmakingSteps,
  person: string
): Promise<UpdateFormulasResult> {
  return expectUpdate(await w.s.read(lastUpdate, person));
}

Given('{actor} is waiting for a match', async (w, person: string) => {
  await waitsForMatch(w, person);
});

Given(
  '{actor} is waiting with a rating of {int}, accepting anyone within {int} points',
  async (w, person: string, rating: number, range: number) => {
    await waitsForMatch(w, person, { rating, range });
  }
);

Given(
  '{actor} has been matched with {actor}',
  async (w, person: string, other: string) => {
    await waitsForMatch(w, person, { rating: 1000, range: 200 });
    await waitsForMatch(w, other, { rating: 1050, range: 200 });
    await w.s.apply(pairUp, 0);
    const matched = await standing(w, person);
    if (matched?.status === 'matched') {
      w.firstMatches.set(person, matched.matchId);
      w.firstMatches.set(other, matched.matchId);
    }
    if (matched?.status !== 'matched') {
      throw new Error(`setup: ${person} and ${other} were not matched`);
    }
  }
);

Given('{actor} has stopped waiting', async (w, person: string) => {
  await waitsForMatch(w, person);
  await w.s.apply(stop, { person });
  if (!(await leaveResult(w, person)).removed) {
    throw new Error(`setup: ${person} did not stop waiting`);
  }
});

Given(
  '{actor} has widened her/his range to {int} points',
  async (w, person: string, range: number) => {
    await w.s.apply(changeRange, { person, range });
    if (!(await updateResult(w, person)).updated) {
      throw new Error(`setup: ${person}'s range did not change`);
    }
  }
);

When(
  '{actor} waits for a match with a rating of {int}',
  async (w, person: string, rating: number) => {
    await waitsForMatch(w, person, { rating });
  }
);

When('{actor} stops waiting', async (w, person: string) => {
  await w.s.apply(stop, { person });
});

When(
  '{actor} widens her/his range to {int} points',
  async (w, person: string, range: number) => {
    await w.s.apply(changeRange, { person, range });
  }
);

When('matchmaking pairs people up', async (w) => {
  await w.s.apply(pairUp, 0);
});

Then('{actor} is (still )waiting', async (w, person: string) => {
  expect((await standing(w, person))?.status).toBe('waiting');
});

Then(
  "{actor}'s wait shows her/his name and a rating of {int}",
  async (w, person: string, rating: number) => {
    expect((await standing(w, person))?.data).toEqual({
      ...RatingAttr(rating),
      ...NameAttr(person),
    });
  }
);

Then('Alice is told she/he is already waiting', async (w) => {
  expect((await w.s.read(lastBegin))?.outcome).toBe('already_waiting');
});

Then('Alice sees she/he stopped waiting', async (w) => {
  expect((await leaveResult(w, 'alice')).removed).toBe(true);
});

Then('{actor} is not waiting( for a match)', async (w, person: string) => {
  expect(await standing(w, person)).toBeNull();
});

Then('{actor} is told there was nothing to stop', async (w, person: string) => {
  expect((await leaveResult(w, person)).removed).toBe(false);
});

Then(
  '{actor} is matched with {actor}',
  async (w, person: string, other: string) => {
    await expectMatchedWith(w, person, other);
  }
);

Then('Alice sees her/his change counted', async (w) => {
  expect((await updateResult(w, 'alice')).updated).toBe(true);
});

Then(
  '{actor} is told her/his change did not count',
  async (w, person: string) => {
    expect((await updateResult(w, person)).updated).toBe(false);
  }
);
