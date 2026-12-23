import { afterEach, expect, test } from 'bun:test';
import type { MultiplayerRatingView } from '@libs/game-matchmaking-client-ts/multiplayer-ratings';
import {
  LEARNING_GAMES,
  suggestedStakes,
  usePreferredStakes,
} from '@libs/game-matchmaking-client-ts/use-preferred-stakes';
import { games } from '@pkgs/game-ui-client-ts/fixtures/game-ids';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const played = (rated: number, casualGames = 0): MultiplayerRatingView => ({
  pool: 'game',
  rating: 1500,
  games: rated,
  casualGames,
});

function mount(kv: KvImplInMemory) {
  const [myId, account] = createSignal('alice');
  const [gameId, game] = createSignal<string>(games.connectFour);
  const [ratings, rate] = createSignal<readonly MultiplayerRatingView[]>([]);
  let preference: ReturnType<typeof usePreferredStakes> | undefined;
  function Setup() {
    preference = usePreferredStakes({ myId, gameId }, ratings);
    return null;
  }
  const { unmount } = render(() => (
    <KvProvider value={kv}>
      <Setup />
    </KvProvider>
  ));
  if (!preference) throw new Error('Setup failed to mount');
  return { ...preference, account, game, rate, unmount };
}

test('casual is suggested while somebody learns a game, then rated', () => {
  expect(LEARNING_GAMES).toBe(3);
  expect(suggestedStakes([])).toBe('casual');
  expect(suggestedStakes([played(2)])).toBe('casual');
  expect(suggestedStakes([played(0, 2)])).toBe('casual');
  expect(suggestedStakes([played(1, 2)])).toBe('rated');
  expect(suggestedStakes([played(1), played(0, 1), played(1)])).toBe('rated');
});

test("a person's own choice outlives the suggestion, for that game only", async () => {
  const kv = new KvImplInMemory();
  const view = mount(kv);
  view.rate([played(40)]);
  flush();
  expect(view.stakes()).toBe('rated');
  view.choose('casual');
  flush();
  expect(view.stakes()).toBe('casual');
  view.game(games.wordTiles);
  flush();
  expect(view.stakes()).toBe('rated');
  view.game(games.connectFour);
  view.account('bob');
  flush();
  expect(view.stakes()).toBe('rated');
  view.account('alice');
  flush();
  expect(view.stakes()).toBe('casual');
});

test('a visitor without an account sees the suggestion and saves nothing', () => {
  const view = mount(new KvImplInMemory());
  view.account('');
  flush();
  view.choose('rated');
  flush();
  expect(view.stakes()).toBe('casual');
});
