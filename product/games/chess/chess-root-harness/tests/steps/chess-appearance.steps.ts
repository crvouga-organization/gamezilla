import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

async function settings(w: HarnessWorld, actor: string) {
  await w.s.apply(startSpace, actor);
  await w.s.apply(pickGame, actor, 'chess');
  await w.s.apply(openGameChoice, actor, 'settings');
}

Given('{actor} opens chess settings', settings);
When(
  '{actor} chooses the Orchard board and high contrast pieces',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('chess-board-board-theme-control-emerald').tap();
    await ui.get('chess-board-piece-set-control-high-contrast').tap();
  }
);
When('{actor} resets chess settings', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('game-settings-reset').tap();
});

async function preview(w: HarnessWorld, actor: string, look: string) {
  await w.s.until(
    async (s) =>
      (await actorUi(s, actor)).get('chess-look').attribute('data-look'),
    {
      pred: (value) => value === look,
      maxMs: 30000,
    }
  );
}

Then(
  '{actor} sees high contrast pieces on Orchard squares in the preview',
  (w, actor: Actor) => preview(w, actor, 'emerald high-contrast')
);
Then(
  '{actor} sees carved pieces on Maple squares in the preview',
  (w, actor: Actor) => preview(w, actor, 'default carved')
);
Then(
  "{actor}'s other device shows high contrast pieces on Orchard squares in chess settings",
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    await settings(w, device);
    await preview(w, device, 'emerald high-contrast');
  }
);

const always = 'chess-moves-confirm-moves-control-always';
When('{actor} chooses to confirm every chess move', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get(always).tap();
});

Then(
  "{actor}'s other device shows Always for move confirmation",
  async (w, actor: Actor) => {
    const device = otherDevice(actor);
    await settings(w, device);
    await w.s.until(
      async (s) =>
        (await actorUi(s, device)).get(always).attribute('aria-checked'),
      { pred: (value) => value === 'true', maxMs: 30000 }
    );
  }
);
