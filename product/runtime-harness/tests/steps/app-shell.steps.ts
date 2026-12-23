import { spawnActor } from '@product/app-harness/actions';
import { Then, When } from '@product/app-harness/define';
import { playerIdentityOf } from '@product/app-harness/identity';
import type { Actor } from '@product/app-harness/parameter-types';
import { focusActor } from '@product/app-harness/shell-actions';
import { onScreen, tabsVisible } from '@product/app-harness/ui-reads';
import { playProductRoute } from '@product/runtime-harness/product-journey-driver';
import { openSettingsAs } from '../keyboard-actions';

const SETTINGS = 'more';
const SPACES = 'spaces';
const PROFILE = 'profile';

When('{actor} opens the app', async (w, actor: Actor) => {
  await w.s.apply(spawnActor, actor);
  await playProductRoute(w, 'Opening the app lands on Spaces', {
    events: {},
    observations: {
      'Identity: Guest': async () => {
        await w.s.until(
          async (s) => (await playerIdentityOf(s, actor))?.isAnon === true
        );
      },
      'Spaces: Lobby': async () => {
        await w.s.until((s) => onScreen(s, actor, SPACES));
      },
    },
  });
});

Then('{actor} sees the tabs', async (w, actor: Actor) => {
  await w.s.until((harness) => tabsVisible(harness, actor));
});

When('{actor} opens Settings', async (w, actor: Actor) => {
  await w.s.apply(openSettingsAs, actor);
});

Then('{actor} is (still )on Settings', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.until((harness) => onScreen(harness, actor, SETTINGS));
});

Then('{actor} is (still )on Spaces', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.until((harness) => onScreen(harness, actor, SPACES));
});

Then('{actor} is (still )on Profile', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  await w.s.until((harness) => onScreen(harness, actor, PROFILE));
});
