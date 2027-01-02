import { expect } from 'bun:test';
import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { sequentialFocusOrder } from '@platform/a11y-shared/focus';
import { isHiddenFromAt } from '@platform/a11y-shared/visibility';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { expectGameSessionReady } from '@product/app-shell-harness/game-session-journey';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorPage,
  keyboardElement,
  pressTab,
  tabTo,
} from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const { When, Then } = stepsFor<HarnessWorld>();
const fieldName = 'Chess move or command';
const play = scenarioAction({
  name: 'typeOpeningMove',
  act: async (s, move: string) => {
    const ui = await actorUi(s, 'alice');
    await tabTo(s, 'alice', Handles.spaceMode('vs-bot'));
    await ui.key('enter');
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
