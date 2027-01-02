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

const CHESS_IN_EXPLORE = 'browse-game-chess';

When('Alice chooses Chess from Explore', async (w) => {
  await w.journey.act('chooseChessInExplore', async (ui) => {
    await openTab(ui, Handles.tabSearch);
    await tap(ui, CHESS_IN_EXPLORE);
  });
});

Then("Alice's lobby offers a new space and names no game", async (w) => {
  await w.journey.act('observeLobby', async (ui) => {
    await openTab(ui, Handles.tabSpaces);
    await expectVisible(ui, Handles.spaceStart);
    const lobby = (await ui.get(Handles.spacesListReady).text()) ?? '';
    const named = GAME_OUTLINES.filter((game) => lobby.includes(game.title));
    expect(named).toEqual([]);
  });
});

Then(
  "Alice's lobby lists her space and Explore still offers games",
  async (w) => {
    await w.journey.act('observeLobbyWithSpace', async (ui) => {
      await tap(ui, Handles.spaceClose);
      await expectVisible(ui, Handles.spacesHostingCount);
      await openTab(ui, Handles.tabSearch);
      await expectVisible(ui, CHESS_IN_EXPLORE);
    });
  }
);
