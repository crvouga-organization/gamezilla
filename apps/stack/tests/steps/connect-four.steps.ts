import {
  isFirstPlayer,
  observeGameJourney,
  playGameJourney,
} from '@product/app-shell-harness/game-journey';
import { CONNECT_FOUR_PLAYABLE } from '@product/connect-four-harness/connect-four-playable';
import { Then, When } from './define';

When('the team checks Connect Four in this environment', async (w) => {
  w.memo.set(
    'connect-four-first',
    await playGameJourney(w.journey, CONNECT_FOUR_PLAYABLE)
  );
});
Then(
  'two people can find each other and complete Connect Four with the same result',
  async (w) => {
    const first = w.memo.get('connect-four-first');
    if (!isFirstPlayer(first)) throw new Error('Connect Four did not start');
    await observeGameJourney(w.journey, CONNECT_FOUR_PLAYABLE, first);
  }
);
