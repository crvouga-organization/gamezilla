import { assert } from '@platform/assert-shared/singleton';
import { chessCourse } from '@product/chess-root-client/chess-course';
import { chessLesson } from '@product/chess-root-client/chess-lesson';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

export const chessPracticeMoves = chessCourse.map((script) =>
  script.turns.map((turn) => turn.action)
);

const QUEEN_SQUARE = 'd7';

export function chessLessonControl(id: string) {
  const index = chessLesson.findIndex((step) => step.id === id);
  assert.inRange(
    index,
    0,
    chessLesson.length - 1,
    `the chess course must have the lesson ${id}`
  );
  return `practice-lesson-${index + 1}`;
}

export const openPracticeLesson = scenarioAction({
  name: 'openPracticeLesson',
  act: async (s, actor: string, id: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(chessLessonControl(id)).tap();
    await ui.get('practice-board').wait('visible');
  },
});

export const movePracticePawn = scenarioAction({
  name: 'movePracticePawn',
  act: async (s, actor: string, square: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('practice-board-square-e2').key('enter');
    await ui.get(`practice-board-square-${square}`).key('enter');
  },
});

export const playFromLesson = scenarioAction({
  name: 'playFromLesson',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('practice-play').tap();
    await ui.get('game-session-board-square-e2').wait('visible');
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
