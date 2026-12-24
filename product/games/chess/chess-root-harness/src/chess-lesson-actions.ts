import { chessLesson } from '@product/chess-root-client/chess-lesson';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { assert } from '@platform/assert-shared/singleton';

const QUEEN_SQUARE = 'd7';

export const openPracticeLesson = scenarioAction({
  name: 'openPracticeLesson',
  act: async (s, actor: string, id: string) => {
    const index = chessLesson.findIndex((step) => step.id === id);
    assert.inRange(
      index,
      0,
      chessLesson.length - 1,
      `the chess course must have the lesson ${id}`
    );
    const ui = await actorUi(s, actor);
    await ui.get(`practice-lesson-${index + 1}`).tap();
    await ui.get(`practice-board-square-${QUEEN_SQUARE}`).wait('visible');
  },
});

export const movePracticeQueen = scenarioAction({
  name: 'movePracticeQueen',
  act: async (s, actor: string, square: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(`practice-board-square-${QUEEN_SQUARE}`).key('enter');
    await ui.get(`practice-board-square-${square}`).key('enter');
  },
});

export async function practiceQueen(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  return {
    prompt: await ui.get('practice-prompt').text(),
    square: await ui
      .get(`practice-board-square-${QUEEN_SQUARE}`)
      .attribute('aria-label'),
    next: await ui.get('practice-next').isVisible(),
  };
}
