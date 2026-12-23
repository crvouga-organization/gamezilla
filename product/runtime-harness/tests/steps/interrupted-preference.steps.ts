import { When } from '@product/app-harness/define';
import type { Actor } from '@product/app-harness/parameter-types';
import { runIntoTrouble } from '@product/runtime-harness/preference-recovery';

When('{actor} runs into trouble', async (w, actor: Actor) => {
  await w.s.apply(runIntoTrouble, actor);
});
