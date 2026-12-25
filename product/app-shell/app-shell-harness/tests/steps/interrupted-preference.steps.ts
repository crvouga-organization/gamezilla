import { runIntoTrouble } from '@product/app-shell-harness/preference-recovery';
import { When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

When('{actor} runs into trouble', async (w, actor: Actor) => {
  await w.s.apply(runIntoTrouble, actor);
});
