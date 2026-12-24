import {
  offerBack,
  offline,
  playOn,
  rematch,
} from '@product/app-shell-harness/journey-multiplayer-return';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { stepsFor } from '@platform/gherkin-shared/registry';

const { When, Then } = stepsFor<AppWorld>();
When(
  'White returns to a five-minute game after offering a draw and the players make the moves e4 and e5',
  async (w) => start(w, 'A multiplayer draw offer does not freeze play', playOn)
);
Then(
  'the offer survives e4 and ends on e5 with the game still in progress',
  async (w) => finish(w, 'A multiplayer draw offer does not freeze play')
);
When(
  'White returns to a five-minute game with a draw pending and Black offers a draw back',
  async (w) =>
    start(w, 'Offering the multiplayer draw back accepts it', offerBack)
);
Then('both players have a draw by agreement', async (w) =>
  finish(w, 'Offering the multiplayer draw back accepts it')
);
When(
  'after e4 and e5 Alice’s opponent resigns and accepts her rematch',
  async (w) =>
    start(w, 'Multiplayer search, game and rematch form one journey', rematch)
);
Then('both players can play the opening again on a new board', async (w) =>
  finish(w, 'Multiplayer search, game and rematch form one journey')
);
When(
  'Alice loses connection, her opponent resigns and Alice reconnects to review the moves',
  async (w) =>
    start(w, 'Returning to multiplayer sees the completed outcome', offline)
);
Then(
  'Alice can return from the earlier position to her winning result',
  async (w) => finish(w, 'Returning to multiplayer sees the completed outcome')
);
