import { expect } from 'bun:test';
import { contentDeviceOnline } from '@product/game-puzzle-harness/offline-actions';
import { playedPosition } from '@product/sokoban-harness/play-controls';
import { shownPlay, toldOnScreen } from '@product/sokoban-harness/sokoban-play';
import {
  completedStarters,
  completeStarterPuzzle,
  continueStarterPack,
  offeredStarter,
  playingStarter,
  starterCount,
  startStarterPuzzle,
  startWarehousePuzzle,
  takeShippedPacksOffline,
} from '@product/sokoban-harness/sokoban-starter';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import { Given, Then, When } from './world';

const BOB = 'bob:phone';
type World = Parameters<Parameters<typeof Given>[1]>[0];
const ORDINAL: Readonly<Record<string, number>> = { first: 0, second: 1 };

Given('Bob is a guest', () => undefined);

Given("Bob's phone has no connection", (w) =>
  w.s.apply(takeShippedPacksOffline, BOB)
);
Given(
  'Bob is playing {string} from the Sokoban pack {string}',
  (w, puzzle: string, pack: string) =>
    w.s.apply(startWarehousePuzzle, BOB, pack, puzzle)
);
Given('Bob is playing the first starter puzzle', (w) =>
  w.s.apply(startStarterPuzzle, BOB, 0)
);
Given('Bob has completed the first starter puzzle', (w) =>
  w.s.apply(completeStarterPuzzle, BOB, 0)
);
Given('Bob has completed every starter puzzle', async (w) => {
  const count = await w.s.read(starterCount, BOB);
  for (let index = 0; index < count; index += 1)
    await w.s.apply(completeStarterPuzzle, BOB, index);
});
Given(
  'Bob has completed the first starter puzzle on his offline phone',
  async (w) => {
    await w.s.apply(takeShippedPacksOffline, BOB);
    await w.s.apply(completeStarterPuzzle, BOB, 0);
  }
);

When('Bob starts the first starter puzzle', (w) =>
  w.s.apply(startStarterPuzzle, BOB, 0)
);
When('Bob continues the starter pack', (w) =>
  w.s.apply(continueStarterPack, BOB)
);
When("Bob's phone is back online", (w) => w.s.apply(contentDeviceOnline, BOB));

async function atStart(w: World, ordinal: string): Promise<void> {
  expect(await w.s.read(playingStarter, BOB)).toBe(ORDINAL[ordinal] ?? -1);
  const played = await w.s.read(playedPosition, BOB);
  const board = decodeSokobanBoard(played?.definition ?? '');
  if (!board.valid) throw new Error('The starter board is unreadable');
  expect(played?.position.worker ?? null).toEqual(board.value.worker);
  expect(await w.s.read(shownPlay, BOB)).toMatchObject({
    moves: 0,
    pushes: 0,
  });
}

Then(
  "Bob sees the {word} starter puzzle's starting position",
  (w, ordinal: string) => atStart(w, ordinal)
);
Then(
  'Bob is offered the second starter puzzle as the next puzzle',
  async (w) => {
    expect(await w.s.read(offeredStarter, BOB)).toBe(1);
  }
);
Then('Bob is not offered an unfinished puzzle', async (w) => {
  expect(await w.s.read(toldOnScreen, BOB)).toBe('no-unfinished-puzzle');
});
Then("Bob's tablet shows the first starter puzzle completed", async (w) => {
  const done = await w.s.until((s) => completedStarters(s, 'bob:tablet'), {
    pred: (set) => set.has(0),
    maxMs: 5000,
  });
  expect(done.has(0)).toBe(true);
});
