import { expect } from 'bun:test';
import { multiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const WAITING = 'multiplayer-while-waiting';
const CLOSE = 'multiplayer-while-waiting-close';
const OUTLOOK = 'multiplayer-waiting-outlook';
const PRACTICE_BOARD = 'multiplayer-practice-board';
const OTHER_CLOCK = 'multiplayer-other-clock';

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

function toldWhileWaiting(w: HarnessWorld, actor: string, words: string) {
  return w.s.until((s) => multiplayerText(s, actor, OUTLOOK), {
    pred: (said) => said?.includes(words) === true,
  });
}

function boardShown(w: HarnessWorld, actor: string, shown: boolean) {
  return w.s.until(
    async (s) => (await actorUi(s, actor)).get(PRACTICE_BOARD).isVisible(),
    { pred: (visible) => visible === shown }
  );
}

async function practicing(w: HarnessWorld, actor: string) {
  await chooseHelp(w, actor, 'multiplayer-practice');
  await boardShown(w, actor, true);
}

Given('{actor} has started a practice game', (w, actor: string) =>
  practicing(w, actor)
);

When('{actor} starts a practice game', (w, actor: string) =>
  practicing(w, actor)
);
When('{actor} stops practicing', (w, actor: string) =>
  chooseHelp(w, actor, 'multiplayer-practice-stop')
);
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
  '{actor} sees it is her turn in the practice game',
  async (w, actor: string) => {
    expect(await boardShown(w, actor, true)).toBe(true);
    await toldWhileWaiting(w, actor, 'Practice game: your turn');
  }
);
Then('{actor} sees no practice game', async (w, actor: string) => {
  expect(await boardShown(w, actor, false)).toBe(false);
});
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
  await w.s.until(
    (s) => multiplayerText(s, actor, 'multiplayer-stats-online'),
    { pred: (online) => online !== null && online.trim() !== '—' }
  );
  const offered = await w.s.read(async (s) => {
    const ui = await openHelp(s, actor);
    const visible = await ui.get(OTHER_CLOCK).isVisible();
    await ui.get(CLOSE).tap();
    return visible;
  });
  expect(offered).toBe(false);
});
