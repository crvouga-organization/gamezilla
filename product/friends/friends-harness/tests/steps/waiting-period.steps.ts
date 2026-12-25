import { letTimePass } from '@product/test-world-harness/actions';
import { When } from '@product/test-world-harness/define';

const DAY_MS = 24 * 60 * 60 * 1000;

When('a day passes', async (w) => {
  await w.s.apply(letTimePass, DAY_MS);
});
