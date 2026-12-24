import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  type QuickPlayGame,
  useQuickPlayGames,
} from '@product/quick-play-client/quick-play-games';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { gameFamily } from '@platform/turn-game-shared/game-rules';

type Registered = (typeof GAME_DEFINITIONS)[number];

function familyOf(game: Registered): string {
  return game.registration === undefined
    ? game.id
    : gameFamily(game.registration.rules);
}

function kindsOf(game: Registered): readonly QuickPlayKind[] {
  const offered = game.registration?.capabilities;
  const kinds: QuickPlayKind[] = [];
  if (offered?.['vs-bot'] !== undefined) kinds.push('computer');
  if (offered?.matchmaking !== undefined) kinds.push('person');
  if (offered?.puzzles !== undefined || game.puzzleContent !== undefined)
    kinds.push('puzzle');
  return kinds;
}

function shelf(): readonly QuickPlayGame[] {
  let games: readonly QuickPlayGame[] = [];
  function Probe() {
    games = useQuickPlayGames()();
    return null;
  }
  renderWithI18n(() => (
    <QuickPlayGames>
      <Probe />
    </QuickPlayGames>
  )).unmount();
  return games;
}

test('home lists every registered game family once, by its own name', () => {
  const families = new Set(GAME_DEFINITIONS.map(familyOf));
  const listed = shelf();
  expect(listed.map((game) => game.id).toSorted()).toEqual(
    [...families].toSorted()
  );
  for (const game of listed)
    expect(
      GAME_CLIENT_DEFINITIONS.find((client) => client.id === game.id)?.title
    ).toContain(game.name);
});

test('home offers each game exactly the ways it can be played', () => {
  for (const game of shelf()) {
    const registered = GAME_DEFINITIONS.find((each) => each.id === game.id);
    if (registered === undefined) throw new Error(game.id);
    expect({ id: game.id, kinds: game.kinds }).toEqual({
      id: game.id,
      kinds: kindsOf(registered),
    });
  }
});
