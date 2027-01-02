import { expect } from 'bun:test';
import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { sequentialFocusOrder } from '@platform/a11y-shared/focus';
import { isHiddenFromAt } from '@platform/a11y-shared/visibility';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { expectGameSessionReady } from '@product/app-shell-harness/game-session-journey';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorPage,
  keyboardElement,
  pressTab,
  tabTo,
} from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const { When, Then } = stepsFor<HarnessWorld>();
const MAX_GAMES = 50;
const fieldName = 'Chess move or command';

async function chooseChessByKeyboard(s: ProductHarness): Promise<void> {
  const ui = await actorUi(s, 'alice');
  const game = ui.get(Handles.spaceGameSelect);
  await game.expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  if ((await game.attribute('data-target')) === 'chess') return;
  await tabTo(s, 'alice', Handles.spaceGameSelect);
  await ui.key('enter');
  await s.session.waitForIdle();
  const page = await actorPage(s, 'alice');
  const chess = Handles.spaceGameOption('chess');
  await ui.key('home');
  for (let press = 0; press < MAX_GAMES; press++) {
    if (keyboardElement(page)?.getAttribute('data-testid') === chess) {
      await ui.key('enter');
      await s.session.waitForIdle();
      return;
    }
    await ui.key('arrowDown');
  }
  throw new Error('The arrow keys did not reach Chess.');
}

const play = scenarioAction({
  name: 'typeOpeningMove',
  act: async (s, move: string) => {
    const ui = await actorUi(s, 'alice');
    await tabTo(s, 'alice', Handles.spaceMode('vs-bot'));
    await ui.key('enter');
    await chooseChessByKeyboard(s);
    await tabTo(s, 'alice', 'game-session-start');
    await ui.key('enter');
    await expectGameSessionReady(ui);
    const page = await actorPage(s, 'alice');
    const bound = sequentialFocusOrder(page).length + 1;
    for (let i = 0; i < bound; i++) {
      const field = keyboardElement(page);
      if (
        field instanceof HTMLInputElement &&
        accessibleName(field) === fieldName
      ) {
        field.value = move;
        field.dispatchEvent(
          new InputEvent('input', { bubbles: true, data: move })
        );
        await s.session.waitForIdle();
        await ui.key('enter');
        return;
      }
      await pressTab(s, page);
    }
    throw new Error('Tab did not reach the chess move field.');
  },
});

When(
  'Alice starts Chess with the keyboard and types {string}',
  async (w, move: string) => {
    await w.s.apply(play, move);
  }
);

async function listen(w: HarnessWorld, expected: RegExp, square: string) {
  await w.s.until(
    async (s) => {
      const page = await actorPage(s, 'alice');
      return Array.from(page.querySelectorAll('[role="status"]')).some(
        (el) => !isHiddenFromAt(el) && expected.test(el.textContent ?? '')
      );
    },
    { maxMs: 15000 }
  );
  await w.s.read(async (s) => {
    const page = await actorPage(s, 'alice');
    const active = keyboardElement(page);
    expect(active && accessibleName(active)).toBe(fieldName);
    const grid = page.querySelector('[role="grid"]');
    expect(grid && accessibleName(grid)).toBe('Chess board squares');
    expect(
      Array.from(grid?.querySelectorAll('button') ?? [], (el) =>
        accessibleName(el)
      )
    ).toContain(square);
    expect(auditTree(page).map(formatFailure)).toEqual([]);
  });
}

Then('Alice hears the black reply and can type her next move', async (w) => {
  await listen(
    w,
    /^Black (pawn|knight) [a-h][78] to [a-h][56]\./,
    'e4, White pawn'
  );
});
Then(
  'Alice hears the move is illegal and can correct it on the same board',
  async (w) => {
    await listen(w, /^Illegal move\./, 'e2, White pawn');
  }
);
