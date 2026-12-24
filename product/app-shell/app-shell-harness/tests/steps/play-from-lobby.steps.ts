import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { Handles } from '@product/test-ids-shared/handles';
import { stepsFor } from '@platform/gherkin-shared/registry';

type World = HarnessWorld & JourneyWorld;
const { Then } = stepsFor<World>();

Then("Alice's lobby offers a new space and no game", async (w) => {
  await w.journey.act('observeLobby', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await ui.get(Handles.spaceStart).expect.visible();
    await ui.get('quick-play-chess').expect.hidden();
  });
});
