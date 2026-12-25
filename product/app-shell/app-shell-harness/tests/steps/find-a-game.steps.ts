import { stepsFor } from '@platform/gherkin-shared/registry';
import { searchPeople } from '@product/app-shell-harness/account-gestures';
import { expectGameSessionReady } from '@product/app-shell-harness/game-session-journey';
import { tap } from '@product/app-shell-harness/journey-gestures';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { Handles } from '@product/test-ids-shared/handles';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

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
