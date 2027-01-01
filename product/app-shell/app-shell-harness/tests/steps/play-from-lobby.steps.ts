import { expect } from 'bun:test';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { GAME_OUTLINES } from '@product/app-shell-client/game-outlines';
import {
  expectVisible,
  openTab,
  tap,
} from '@product/app-shell-harness/journey-gestures';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { Handles } from '@product/test-ids-shared/handles';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

type World = HarnessWorld & JourneyWorld;
const { When, Then } = stepsFor<World>();

When('Alice requests an immediate game from the lobby', async (w) => {
  await w.journey.act('pressPlayNow', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await tap(ui, Handles.playNow);
  });
});

Then("Alice's lobby offers a new space and names no game", async (w) => {
  await w.journey.act('observeLobby', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await expectVisible(ui, Handles.spaceStart);
    await expectVisible(ui, Handles.spacesGamesTab);
    await expectVisible(ui, Handles.playNow);
    const lobby = (await ui.get(Handles.spacesListReady).text()) ?? '';
    const named = GAME_OUTLINES.filter((game) => lobby.includes(game.title));
    expect(named).toEqual([]);
  });
});

Then("Alice's lobby lists her space and offers no Play now", async (w) => {
  await w.journey.act('observeLobbyWithSpace', async (ui) => {
    await tap(ui, Handles.spaceClose);
    await expectVisible(ui, Handles.spacesHostingCount);
    await expectVisible(ui, Handles.spacesGamesTab);
    await ui.get(Handles.playNow).expect.hidden();
  });
});
