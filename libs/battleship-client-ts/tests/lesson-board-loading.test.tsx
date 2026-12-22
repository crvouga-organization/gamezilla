import { expect, test } from 'bun:test';
import { battleshipLesson } from '@libs/battleship-client-ts/battleship-lesson';
import {
  LessonBattleBoard,
  LessonFleetBoard,
} from '@libs/battleship-client-ts/battleship-lesson-boards';
import { waitFor } from '@solidjs/testing-library';
import { renderBoard } from './render';

const [placeYourFleet] = battleshipLesson;

// regression: battleship-lesson-next-waits-for-board
test('placing the fleet also loads the battle board, so the next lesson opens at once', async () => {
  renderBoard(() => (
    <placeYourFleet.Board
      position={placeYourFleet.initial()}
      moveCount={0}
      syncKey={0}
      complete={false}
      readOnly={false}
      showGuide={false}
      onAction={() => undefined}
      onLeave={() => undefined}
      onGuide={() => undefined}
    />
  ));
  await waitFor(() => {
    expect(LessonFleetBoard.isLoaded?.()).toBe(true);
    expect(LessonBattleBoard.isLoaded?.()).toBe(true);
  });
});
