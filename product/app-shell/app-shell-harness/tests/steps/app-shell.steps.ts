import { spawnActor } from '@libs/harness-ts/actions';
import { Then, When } from '@libs/harness-ts/define';
import { playerIdentityOf } from '@libs/harness-ts/identity';
import type { Actor } from '@libs/harness-ts/parameter-types';
import { focusActor } from '@libs/harness-ts/shell-actions';
import { onScreen, tabsVisible } from '@libs/harness-ts/ui-reads';
import { playProductRoute } from '@libs/runtime-harness-ts/product-journey-driver';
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
