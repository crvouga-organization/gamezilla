import { minimizeSpace } from '@libs/harness-ts/driver-gestures';
import { cutConnection } from '@libs/harness-ts/platform';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { searchPeople } from '@libs/runtime-harness-ts/account-gestures';
import {
  expectGameSessionReady,
  playGameSessionE4,
} from '@libs/runtime-harness-ts/game-session-journey';
import {
  JOURNEY_WAIT_MS,
  openTab,
  tap,
} from '@libs/runtime-harness-ts/journey-gestures';
import type { JourneyWorld } from '@libs/runtime-harness-ts/journey-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';
import { rememberReply } from './local-play.steps';

type World = HarnessWorld & JourneyWorld;
const { Given, When, Then } = stepsFor<World>();

async function playChessFromLobby(w: World) {
  await w.journey.act('playChessFromLobby', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await tap(ui, Handles.quickPlay('chess'));
    await expectGameSessionReady(ui);
    await playGameSessionE4(ui);
  });
}

Given('Alice has opened the app as a guest', async (w) => {
  await w.journey.open('anonymous');
});

Given('Alice has opened the app before ever connecting', async (w) => {
  await cutConnection(w, 'alice');
  await w.journey.open('anonymous');
});

When('Alice chooses Chess in her lobby and plays e4', playChessFromLobby);

Given(
  'Alice has played e4 in Chess from her lobby and received a legal bot reply',
  async (w) => {
    await playChessFromLobby(w);
    await rememberReply(w);
  }
);

When('Alice chooses Connect Four in her lobby', async (w) => {
  await w.journey.act('chooseConnectFourFromLobby', async (ui) => {
    await minimizeSpace(ui, JOURNEY_WAIT_MS);
    await openTab(ui, Handles.tabSpaces);
    await tap(ui, Handles.quickPlay('connect-four'));
  });
});

Then('Alice is told her Chess game is still under way', async (w) => {
  await w.journey.act('observeStillPlaying', async (ui) => {
    await ui.get('space-still-playing').expect.text('Chess', {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
  });
});

async function typeIntoSearch(w: World, text: string) {
  await w.journey.act('typeIntoSearch', searchPeople(text));
}

When('Alice types {string} into people search', typeIntoSearch);

When(
  'Alice types {string} into people search and chooses Connect Four',
  async (w, text: string) => {
    await typeIntoSearch(w, text);
    await w.journey.act('chooseFoundGame', (ui) =>
      tap(ui, 'game-found-connect-four')
    );
  }
);

Then('Alice has an empty Connect Four board and the first turn', async (w) => {
  await w.journey.act('observeConnectFour', async (ui) => {
    await expectGameSessionReady(ui);
    await ui.get('game-session-board-column-4').expect.visible();
    await ui.get('game-session-review-move-1').expect.hidden();
  });
});

Then('Alice is shown no game', async (w) => {
  await w.journey.act('observeNoGameFound', async (ui) => {
    await ui.get(Handles.searchInput).expect.visible();
    await ui.get('game-found').expect.hidden();
  });
});
