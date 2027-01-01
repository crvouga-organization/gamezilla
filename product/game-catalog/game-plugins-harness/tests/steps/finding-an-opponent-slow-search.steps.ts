import { expect } from 'bun:test';
import { openSearchDetails } from '@product/game-matchmaking-harness/multiplayer-presentation';
import { multiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { opponentSearchView } from '@product/game-matchmaking-harness/opponent-seeking';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const WAITING = 'multiplayer-while-waiting';
const CLOSE = 'multiplayer-while-waiting-close';
const OUTLOOK = 'multiplayer-waiting-outlook';
const OTHER_CLOCK = 'multiplayer-other-clock';

Given(
  '{actor} is practising a lesson while she waits',
  async (w, actor: string) => {
    await w.s.read(async (s) => {
      const ui = await actorUi(s, actor);
      const warmUp = ui.get('multiplayer-warm-up');
      await warmUp.wait('visible');
      await warmUp.tap();
      await ui.get('practice-prompt').wait('visible');
      expect((await opponentSearchView(s, actor)).search?.standing).toBe(
        'waiting'
      );
    });
  }
);

Then(
  '{actor} sees the new game in place of the lesson',
  async (w, actor: string) => {
    await w.s.until((s) => opponentSearchView(s, actor), {
      pred: (view) => view.board && view.game?.outcome === 'ongoing',
    });
    await w.s.read(async (s) => {
      const ui = await actorUi(s, actor);
      expect(await ui.get('practice-prompt').isVisible()).toBe(false);
    });
  }
);

async function openHelp(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  await ui.get(WAITING).wait('visible');
  await ui.get(WAITING).tap();
  await ui.get(CLOSE).wait('visible');
  return ui;
}

function chooseHelp(w: HarnessWorld, actor: string, row: string) {
  return w.s.read(async (s) => {
    const ui = await openHelp(s, actor);
    await ui.get(row).wait('visible');
    await ui.get(row).tap();
  });
}

async function readDetails(s: ProductHarness, actor: string, target: string) {
  const ui = await actorUi(s, actor);
  await openSearchDetails(ui);
  return multiplayerText(s, actor, target);
}

function toldWhileWaiting(w: HarnessWorld, actor: string, words: string) {
  return w.s.until((s) => readDetails(s, actor, OUTLOOK), {
    pred: (said) => said?.includes(words) === true,
  });
}

When('{actor} searches at the clock she is offered', (w, actor: string) =>
  chooseHelp(w, actor, OTHER_CLOCK)
);

Then('{actor} is told nobody else is looking for the game', (w, actor) =>
  toldWhileWaiting(w, String(actor), 'Nobody else is looking for this game')
);
Then('{actor} is told nobody else is looking at her clock', (w, actor) =>
  toldWhileWaiting(w, String(actor), 'Nobody else is looking at this clock')
);
Then(
  '{actor} is told her game starts as soon as an opponent is found',
  (w, actor: string) =>
    toldWhileWaiting(w, actor, 'as soon as an opponent is found')
);
Then(
  '{actor} is offered to search at {word} instead',
  async (w, actor: string, clock: string) => {
    const offered = await w.s.until(
      async (s) => {
        const ui = await openHelp(s, actor);
        const row = ui.get(OTHER_CLOCK);
        const said = (await row.isVisible()) ? await row.text() : null;
        await ui.get(CLOSE).tap();
        return said;
      },
      { pred: (said) => said !== null }
    );
    expect(offered).toContain(`Search at ${clock} instead`);
  }
);
Then('{actor} is offered no other clock', async (w, actor: string) => {
  await w.s.until((s) => readDetails(s, actor, 'multiplayer-stats-online'), {
    pred: (online) => online !== null && online.trim() !== '—',
  });
  await w.s.read(async (s) => {
    if (!(await (await actorUi(s, actor)).get(WAITING).isVisible())) return;
    const ui = await openHelp(s, actor);
    expect(await ui.get(OTHER_CLOCK).isVisible()).toBe(false);
    await ui.get(CLOSE).tap();
  });
});
Then('{actor} can switch to a rated search', async (w, actor: string) => {
  await w.s.read(async (s) => {
    const ui = await openHelp(s, actor);
    const option = ui.get('multiplayer-other-stakes');
    expect(await option.text()).toContain('Switch to Rated');
    expect(await option.text()).toContain('counts toward your rating');
    await ui.get(CLOSE).tap();
  });
});
