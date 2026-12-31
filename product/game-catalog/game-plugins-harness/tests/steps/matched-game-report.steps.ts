import { expect } from 'bun:test';
import {
  matchedGameOf,
  ownerOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import {
  givenSentReports,
  holdsReports,
  reportAnswer,
  reportMatchedOpponent,
  reportsAbout,
} from '@product/game-matchmaking-harness/multiplayer-reports';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { notOffered } from './matched-game-over.steps';

const BEFORE = 'matched-game:before-the-report';

async function told(
  w: HarnessWorld,
  person: string,
  answer: 'sent' | 'refused'
): Promise<string> {
  const shown = await w.s.read(reportAnswer, person);
  expect(shown?.answer).toBe(answer);
  return shown?.text ?? '';
}

Given('{actor} has sent ten unfair play reports today', (w, person: string) =>
  w.s.apply(givenSentReports, person, 10)
);

When(
  '{actor} reports {actor} for unfair play',
  async (w, person: string, opponent: string) => {
    w.memo.set(BEFORE, await matchedGameOf(w, opponent));
    await w.s.apply(reportMatchedOpponent, person);
  }
);

Then('{actor} is told her report was sent', async (w, person: string) => {
  await told(w, person, 'sent');
});
Then(
  '{actor} is told she has sent every report she can send today',
  async (w, person: string) => {
    expect(await told(w, person, 'refused')).toContain(
      'every report you can send today'
    );
  }
);
Then(
  "the team's review list has {actor}, reported by {actor} for this matched game",
  async (w, opponent: string, person: string) => {
    expect(await w.s.read(reportsAbout, opponent)).toEqual([
      {
        reporter_id: await ownerOf(w, person),
        game_id: (await matchedGameOf(w, person)).id,
      },
    ]);
  }
);
Then(
  "the team's review list does not have {actor}",
  async (w, person: string) => {
    expect(await w.s.read(reportsAbout, person)).toEqual([]);
  }
);
Then(
  '{actor} sees the same finished matched game as before the report',
  async (w, person: string) => {
    expect<unknown>(await matchedGameOf(w, person)).toEqual(w.memo.get(BEFORE));
  }
);
Then(
  'neither {actor} nor {actor} has an unfair play report on their device',
  async (w, first: string, second: string) => {
    for (const person of [first, second])
      expect(await w.s.read(holdsReports, person)).toBe(false);
  }
);
Then(
  '{actor} cannot report {actor} for unfair play',
  async (w, person: string, opponent: string) => {
    await notOffered(w, person, ['multiplayer-report']);
    expect(await w.s.read(reportsAbout, opponent)).toEqual([]);
  }
);
