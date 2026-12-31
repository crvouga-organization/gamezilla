import { validation } from '@platform/assert-shared/singleton';
import {
  gameSides,
  prepareTurnGames,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import {
  hostSpace,
  JOURNEY_WAIT_MS,
  openGameSetupInSpace,
} from './journey-gestures';
import type { JourneyHost } from './journey-types';
import { stopMultiplayerSpace } from './multiplayer-search-recovery';

export const monitoredGames = TURN_GAMES.games.filter(
  (game) => game.capabilities.matchmaking !== undefined
);

type Player = Pick<JourneyHost, 'open' | 'act' | 'defer' | 'now'>;
type Board = { readonly id: string; readonly side: string };

async function preparePlayer(player: Player, game: RegisteredGame) {
  await player.open('signed-in');
  await player.act('hostMatchmakingSpace', hostSpace);
  player.defer('stopMatchmakingSpace', stopMultiplayerSpace);
  await player.act('chooseMatchmakingGame', async (ui) => {
    await openGameSetupInSpace(
      ui,
      game.rules.id,
      'multiplayer',
      game.rules.family
    );
    await ui
      .get('multiplayer-find')
      .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
    await ui
      .get('multiplayer-offline')
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  });
}

async function find(ui: Driver) {
  await ui.get('multiplayer-find').tap({ timeoutMs: 5000 });
}

export async function beginMatchCheck(
  id: string,
  first: Player,
  another: () => Player
) {
  const game = monitoredGames.find((entry) => entry.rules.id === id);
  validation.ok(game !== undefined, 'Unknown matchmaking game ' + id);
  await prepareTurnGames(TURN_GAMES);
  const players = matchmakingSides(game).map((_, index) =>
    index === 0 ? first : another()
  );
  for (const player of players) await preparePlayer(player, game);
  for (const player of players.slice(1)) {
    await player.act('waitForLastSeat', async (ui) => {
      await find(ui);
      await ui
        .get('multiplayer-waiting')
        .expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
      const alreadyMatched = await ui.get('multiplayer-game').isVisible();
      validation.ok(!alreadyMatched, id + ' matched before the last seat');
    });
  }
  const start = await first.now();
  await first.act('fillLastSeat', find);
  return { players, game, start };
}

async function ownSide(ui: Driver, game: RegisteredGame) {
  const sides = gameSides(game.rules);
  const seats = sides.length === 2 ? ['near', 'far'] : sides;
  for (const key of seats) {
    const seat = ui.get('multiplayer-seat-' + key);
    if (await seat.get('multiplayer-colour').isVisible()) {
      const side = await seat.attribute('data-side');
      validation.ok(
        side !== null && sides.some((s) => s === side),
        'Unknown side for ' + game.rules.id
      );
      return side;
    }
  }
  throw new Error('No participant seat for ' + game.rules.id);
}

async function readBoard(
  ui: Driver,
  game: RegisteredGame,
  timeoutMs: number
): Promise<Board> {
  const board = ui.get('multiplayer-game');
  await board.expect.visible({ timeoutMs });
  await ui.get('multiplayer-colour').expect.visible({ timeoutMs });
  await ui.get('multiplayer-versus').expect.hidden({ timeoutMs });
  const id = await board.attribute('data-game-id');
  const position = await board.attribute('data-fen');
  validation.ok(id !== null && id.length > 0, 'Missing match identity');
  validation.ok(
    position !== null && game.rules.recognizes(position),
    'Wrong board for ' + game.rules.id
  );
  const currentOutcome = await board.attribute('data-outcome');
  validation.ok(currentOutcome === 'ongoing', 'Match already finished');
  const disconnected = await ui.get('multiplayer-offline').isVisible();
  validation.ok(!disconnected, 'Disconnected match');
  return { id, side: await ownSide(ui, game) };
}

export type MatchCheck = {
  readonly game: RegisteredGame;
  readonly start: number;
  readonly players: readonly Pick<Player, 'act' | 'now'>[];
};

export function matchmakingSides(game: RegisteredGame) {
  return gameSides(game.rules);
}

export async function verifyMatchCheck(
  { players, game, start }: MatchCheck,
  limitMs: number
) {
  const boards: Board[] = [];
  for (const player of players) {
    await player.act('verifyAssignedBoard', async (ui) => {
      const remaining = start + limitMs - (await player.now());
      validation.ok(
        remaining > 0,
        game.rules.id + ' exceeded the matchmaking deadline'
      );
      boards.push(await readBoard(ui, game, remaining));
      const checkedAt = await player.now();
      validation.ok(
        checkedAt - start <= limitMs,
        game.rules.id + ' exceeded the matchmaking deadline'
      );
    });
  }
  validation.ok(
    new Set(boards.map((b) => b.id)).size === 1,
    game.rules.id + ' delivered different matches'
  );
  validation.ok(
    new Set(boards.map((b) => b.side)).size === gameSides(game.rules).length,
    game.rules.id + ' did not fill every seat'
  );
}
