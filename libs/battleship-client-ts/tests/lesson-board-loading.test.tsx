import { expect, test } from 'bun:test';
import { battleshipLesson } from '@libs/battleship-client-ts/battleship-lesson';
import type { LessonStep } from '@libs/how-to-play-client-ts/lesson';
import { waitFor } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { byTestId, renderBoard } from './render';

function open(step: LessonStep) {
  renderBoard(() => (
    <Loading fallback={null}>
      <step.Board
        position={step.initial()}
        moveCount={0}
        syncKey={0}
        complete={false}
        readOnly={false}
        showGuide={false}
        onAction={() => undefined}
        onLeave={() => undefined}
        onGuide={() => undefined}
      />
    </Loading>
  ));
}

const loadedBattleBoard = () =>
  Object.keys(require.cache).find((path) =>
    path.endsWith('/src/battleship-board.tsx')
  );

function forgetBattleBoard() {
  const loaded = loadedBattleBoard();
  if (loaded !== undefined) delete require.cache[loaded];
}

// regression: battleship-lesson-next-waits-for-board
test('the battle board arrives with the fleet board, so the next lesson opens at once', async () => {
  const [placeYourFleet] = battleshipLesson;
  forgetBattleBoard();
  expect(loadedBattleBoard()).toBeUndefined();
  open(placeYourFleet);
  await waitFor(() => byTestId('practice-board-cell-a9'));
  expect(loadedBattleBoard()).toBeDefined();
});
