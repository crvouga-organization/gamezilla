import { givenGameSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { Given } from '@product/test-world-harness/define';

Given('{actor} is hosting another space', async (w, actor: string) => {
  await w.s.apply(givenGameSpace, actor);
});
