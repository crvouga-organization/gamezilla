import { validation } from '@platform/assert-shared/singleton';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import type { Square } from '@product/chess-board-core-shared/types';
import { Handles } from '@product/test-ids-shared/handles';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import type { JourneyWorld } from './journey-types';
import {
  expectPuzzlePlayable,
  takeSpaceControlIfNeeded,
} from './space-gestures';

const { Given, When, Then } = stepsFor<JourneyWorld>();

Given(
  'they have opened the shared four-move mate-in-two chess puzzle',
  async (w) => {
    await w.journey.openLink('/chess/puzzle/01Xbe');
    await w.journey.act('openMateInTwo', async (ui) => {
      await ui.get(Handles.puzzleFeedBoardFrame).wait('visible', {
        timeoutMs: JOURNEY_WAIT_MS,
        visibleOr: ['space-use-this-device'],
      });
      await takeSpaceControlIfNeeded(ui);
      await expectPuzzlePlayable(ui);
    });
  }
);

function playMove(from: Square, to: Square) {
  return (w: JourneyWorld) =>
    w.journey.act(`play-${from}-${to}`, async (ui) => {
      await expectVisible(ui, 'puzzle-feed-your-move');
      for (const square of [from, to]) {
        const cell = ui.get(
          chessBoardSquareTestId(Handles.puzzleFeedBoard, square)
        );
        await cell.wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
        await cell.key('enter');
      }
    });
}

Given('they have played g6-g5 on the chess puzzle board', playMove('g6', 'g5'));
When('they play a2-g2 on the chess puzzle board', playMove('a2', 'g2'));

When(
  'they open the line after the reply and choose an earlier move',
  async (w) => {
    await w.journey.act('reviewEarlierMove', async (ui) => {
      await expectVisible(ui, Handles.puzzleFeedMovePly(2));
      await tap(ui, Handles.puzzleFeedMovePly(0));
    });
  }
);

When('they close the line and return to the latest move', async (w) => {
  await w.journey.act('returnToLatestMove', async (ui) => {
    await tap(ui, 'puzzle-feed-return-live');
    await ui
      .get('puzzle-feed-return-live')
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  });
});

Then('the chess puzzle result shows Solved', async (w) => {
  await w.journey.act('observeSolvedResult', async (ui) => {
    await expectVisible(ui, Handles.puzzleFeedSummary);
    await ui.get(Handles.puzzleFeedStatusLabel).expect.text('Solved', {
      exact: true,
      timeoutMs: JOURNEY_WAIT_MS,
    });
    const outcome = await ui
      .get(Handles.puzzleFeedSummary)
      .attribute('data-outcome');
    validation.ok(
      outcome === 'solved',
      `Expected solved puzzle result, saw ${outcome}`
    );
  });
});
