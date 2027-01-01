import { expect } from '@playwright/test';
import { tapFindOpponent } from '@product/app-shell-harness/multiplayer-journey';
import { rangeFixture } from '@product/app-shell-harness/range-journey';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { seeSearchRange } from './match-board';
import { accounts } from './people';
import { queue } from './play';
import { hosting } from './variants';

async function changing(d: Director) {
  await hosting(d, d.all, accounts);
  const a = d.actor('A'),
    b = d.actor('B');
  const fixture = rangeFixture(d.stack);
  await fixture.prepare(a.handle, b.handle);
  await queue(d, d.all);
  let widen: (() => Promise<boolean>) | undefined;
  await d.step(
    ['narrow', 'Service fixture', 'A'],
    'Apply ±200, then ±5 and replay the earlier request through the matchmaking service',
    'Alice remains queued with a five-point limit. The UI displays its automatic range only.',
    async () => {
      await expect.poll(async () => (await fixture.waiting()).length).toBe(1);
      widen = await fixture.narrow();
      await a.verify(
        'Replaying the first request leaves the narrower formula intact',
        async () => {
          const [wait] = await fixture.waiting();
          const formulas = wait?.formulas;
          expect(
            typeof formulas === 'string' ? JSON.parse(formulas) : formulas
          ).toMatchObject([{ radius: { baseRadius: 5, maxRadius: 5 } }]);
          return '1000 rating, fixed ±5 in the service';
        }
      );
      await seeSearchRange(a);
    }
  );
  await incompatible(d, fixture);
  await d.step(
    ['widen', 'Service fixture', 'A'],
    'Change the active range to ±200 through the service',
    'The live matchmaker places the same two seekers in one game',
    async () => {
      if (!widen || !(await widen()))
        throw Error('The original wait is no longer active');
      await a.see('multiplayer-game');
      const id = await a.loc('multiplayer-game').getAttribute('data-game-id');
      if (!id) throw Error('Missing game identity');
      await d.together(d.all, async (p) => {
        await p.attribute('multiplayer-game', 'data-game-id', id);
        await p.attribute('multiplayer-game', 'data-outcome', 'ongoing');
        await p.absent('multiplayer-waiting');
      });
    }
  );
}
async function incompatible(
  d: Director,
  fixture: ReturnType<typeof rangeFixture>
) {
  const b = d.actor('B');
  const ratings = async () =>
    (await fixture.waiting()).map((row) => Number(row.primary_rating));
  await d.step(
    ['held', 'Compatibility', 'B'],
    'Basil enters the same 5+0 pool, rated 50 points higher',
    'Both players remain in the queue through a displayed range change',
    async () => {
      await tapFindOpponent(b.ui);
      await b.see('multiplayer-waiting');
      await b.verify('Two distinct seekers 50 points apart', async () => {
        await expect.poll(ratings).toEqual([1000, 1050]);
        return '1000 and 1050';
      });
      await seeSearchRange(b);
      const range = b.loc('multiplayer-waiting-range');
      await expect(range).toBeVisible();
      const initial = await range.innerText();
      await expect(range).not.toHaveText(initial, { timeout: 10000 });
      await d.together(d.all, async (p) => {
        await p.see('multiplayer-waiting');
        await p.absent('multiplayer-game');
      });
    }
  );
}
export const ranges: Plan = {
  spec: journey({
    id: 'change-range',
    title: 'A narrower search holds two players apart',
    description:
      'Two live 5+0 searches, 50 rating points apart. The fixture changes the server range. The client shows automatic widening and has no manual range control.',
    roles: ['Seeker at 1000', 'Seeker at 1050'],
    routes: spaceRoutes,
    features: ['games', 'matchmaking', 'chess'],
    states: [
      'waiting',
      'narrow',
      'replayed choice',
      'incompatible',
      'widen',
      'matched',
    ],
    sources: ['matchmaking/changing-ranges'],
  }),
  perform: changing,
};
