import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';

test('the early catalogue describes the registered match format for each online game', () => {
  function CheckCatalogue() {
    const games = useQuickPlayGames();
    const catalogue = games().flatMap((game) => [
      game,
      ...(game.variants ?? []),
    ]);
    expect(new Set(catalogue.map((game) => game.id)).size).toBe(16);
    for (const game of catalogue) {
      const registered = PLAYABLE_GAME_DEFINITIONS.find(
        ({ registration }) => registration.rules.id === game.id
      )?.registration;
      const match = registered?.capabilities.matchmaking;
      expect(game.kinds.includes('person')).toBe(!!match);
      if (!registered || !match) {
        expect(game.online).toBeUndefined();
        continue;
      }
      const pace = match.turnLimit
        ? { turnSeconds: match.turnLimit.seconds }
        : match.clockChoices
          ? 'clock'
          : 'real-time';
      expect(game.online).toEqual({
        players: gameSides(registered.rules).length,
        pace,
      });
    }
    return null;
  }
  renderWithI18n(() => (
    <QuickPlayGames>
      <CheckCatalogue />
    </QuickPlayGames>
  )).unmount();
});
