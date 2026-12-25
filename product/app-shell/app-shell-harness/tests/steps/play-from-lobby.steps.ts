import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { openTab } from '@libs/runtime-harness-ts/journey-gestures';
import type { JourneyWorld } from '@libs/runtime-harness-ts/journey-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';

type World = HarnessWorld & JourneyWorld;
const { Then } = stepsFor<World>();

Then("Alice's lobby offers a new space and no game", async (w) => {
  await w.journey.act('observeLobby', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await ui.get(Handles.spaceStart).expect.visible();
    await ui.get('quick-play-chess').expect.hidden();
  });
});
