import { CHESS_GAME_ID } from '@product/chess-harness/chess-playable';
import { joinMultiplayerSpace } from '@product/game-matchmaking-harness/multiplayer-board';
import { openFindingAnOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import { Given } from '@product/app-harness/define';
import type { Actor } from '@product/app-harness/parameter-types';

Given(
  "{actor} is a guest watching {actor}'s multiplayer game",
  async (w, watcher: Actor, host: Actor) => {
    await w.s.apply(openFindingAnOpponent, host, CHESS_GAME_ID);
    await w.s.apply(joinMultiplayerSpace, watcher, host);
    w.memo.set(`multiplayer:watcher:${watcher}`, true);
  }
);
