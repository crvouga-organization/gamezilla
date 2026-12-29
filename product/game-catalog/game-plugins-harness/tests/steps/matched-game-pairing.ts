import { sendMultiplayerCommand } from '@product/game-matchmaking-harness/multiplayer-commands';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { OPPONENT_SEARCH_RADIUS } from '@product/game-matchmaking-search-shared/search-config';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SECOND_MS = 1000;

const WIDEST_RANGE_MS =
  ((OPPONENT_SEARCH_RADIUS.maxRadius - OPPONENT_SEARCH_RADIUS.baseRadius) /
    OPPONENT_SEARCH_RADIUS.radiusGrowthPerSecond) *
    SECOND_MS +
  SECOND_MS;

const PAIRING_ROUNDS = Math.ceil(WIDEST_RANGE_MS / SECOND_MS) + 1;

const RENEWAL_ROUNDS = SEARCH_LEASE_MS / 3 / SECOND_MS;

async function renewSearches({ s }: HarnessWorld): Promise<void> {
  for (const actor of await s.read(({ actors }) => [...actors.keys()])) {
    const { search } = await s.read(multiplayerView, actor);
    if (search?.standing !== 'waiting') continue;
    await s.apply(sendMultiplayerCommand, actor, {
      name: 'renewOpponentSearch',
      args: { searchId: search.search_id },
    });
  }
}

export async function pairUp(w: HarnessWorld): Promise<void> {
  for (let round = 0; round < PAIRING_ROUNDS; round++) {
    await w.s.apply(pairGameOpponents, 'alice', true);
    if (round * SECOND_MS >= WIDEST_RANGE_MS) return;
    if ((await w.s.read(waitingSearchCount)) === 0) return;
    if (round > 0 && round % RENEWAL_ROUNDS === 0) await renewSearches(w);
    await w.s.advanceTime(SECOND_MS);
  }
}
