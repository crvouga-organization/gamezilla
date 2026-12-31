import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import { readSoundsOn } from '@product/test-world-harness/sounds-preference';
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

const premoves = 'chess-moves-premoves-switch';
const legal = 'chess-board-legal-moves-switch';
const last = 'chess-board-last-move-switch';

When('{actor} turns off premoves and legal moves', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get(premoves).tap();
  await ui.get(legal).tap();
});

When('{actor} turns off the last move highlight', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get(last).tap();
});

async function controlsOnOtherDevice(
  w: HarnessWorld,
  actor: Actor,
  lastEnabled: boolean
) {
  const device = otherDevice(actor);
  await settings(w, device);
  for (const id of [premoves, legal, last]) {
    await w.s.until(
      async (s) => (await actorUi(s, device)).get(id).attribute('aria-checked'),
      {
        pred: (value) =>
          value === String(id === last ? lastEnabled : !lastEnabled),
        maxMs: 30000,
      }
    );
  }
}

Then(
  "{actor}'s other device shows only the last move enabled among the three chess controls",
  (w, actor: Actor) => controlsOnOtherDevice(w, actor, true)
);
Then(
  "{actor}'s other device shows only the last move disabled among the three chess controls",
  (w, actor: Actor) => controlsOnOtherDevice(w, actor, false)
);

Then("{actor}'s other device has sounds muted", (w, actor: Actor) =>
  w.s.until((s) => readSoundsOn(s, otherDevice(actor)), {
    pred: (enabled) => !enabled,
  })
);

Then("{actor}'s other device has sounds enabled", (w, actor: Actor) =>
  w.s.until((s) => readSoundsOn(s, otherDevice(actor)), {
    pred: (enabled) => enabled,
  })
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
