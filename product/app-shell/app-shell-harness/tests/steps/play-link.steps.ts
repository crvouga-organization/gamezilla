import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  expectGameSessionReady,
  playGameSessionE4,
  resignGameSession,
} from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import {
  expectVisible,
  tap,
} from '@product/app-shell-harness/journey-gestures';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { Handles } from '@product/test-ids-shared/handles';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

type World = HarnessWorld & JourneyWorld;
const { Given, When, Then } = stepsFor<World>();
const FIRST_MOVE = 'game-session-review-move-1';

Given('Alice has just signed in on a new device', async (w) => {
  await w.journey.open('signed-in');
});

Given(
  'Alice has finished a Connect Four game and reopened the app',
  async (w) => {
    await w.journey.openLink('/play/connect-four');
    await w.journey.act('finishConnectFour', async (ui) => {
      await expectGameSessionReady(ui);
      await resignGameSession(ui);
    });
    await w.journey.reopen();
  }
);

Given('Alice has left a Chess game after playing e4', async (w) => {
  await w.journey.openLink('/play/chess');
  await w.journey.act('leaveChess', async (ui) => {
    await expectGameSessionReady(ui);
    await playGameSessionE4(ui);
    await tap(ui, Handles.spaceClose);
    await expectVisible(ui, Handles.spaceStart);
  });
});

When('Alice follows the play link for {string}', async (w, game: string) => {
  await w.journey.openLink(`/play/${game}`);
});

When("Alice asks to play now from the app's icon", async (w) => {
  await w.journey.openLink('/play');
});

Then('Alice has an untouched chessboard and the first turn', async (w) => {
  await w.journey.act('observeChess', async (ui) => {
    await expectGameSessionReady(ui);
    await expectVisible(ui, 'game-session-board-square-e2');
    await ui.get('game-session-start').expect.hidden();
    await ui.get(FIRST_MOVE).expect.hidden();
  });
});

Then('Alice sees e4 still on the board', async (w) => {
  await w.journey.act('observeKeptGame', async (ui) => {
    await expectVisible(ui, 'game-session-board');
    await withBoardMoves(ui, () =>
      ui.get(FIRST_MOVE).expect.text('e4', { exact: true })
    );
  });
});

Then('Alice is told a game of Chess is still under way', async (w) => {
  await w.journey.act('observeStillPlaying', async (ui) => {
    await expectVisible(ui, 'space-still-playing');
    await ui
      .get('space-still-playing')
      .expect.text('A game of Chess is still under way', { exact: false });
  });
});

Then("Alice is told this game isn't here and can go home", async (w) => {
  await w.journey.act('leaveUnavailableLink', async (ui) => {
    await expectVisible(ui, 'play-link-unavailable');
    await tap(ui, 'play-link-unavailable-action');
    await expectVisible(ui, Handles.spaceStart);
  });
});
