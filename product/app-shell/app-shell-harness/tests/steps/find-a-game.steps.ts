import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { searchPeople } from '@libs/runtime-harness-ts/account-gestures';
import { expectGameSessionReady } from '@libs/runtime-harness-ts/game-session-journey';
import { tap } from '@libs/runtime-harness-ts/journey-gestures';
import type { JourneyWorld } from '@libs/runtime-harness-ts/journey-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type World = HarnessWorld & JourneyWorld;
const { Given, When, Then } = stepsFor<World>();

Given('Alice has opened the app as a guest', async (w) => {
  await w.journey.open('anonymous');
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
