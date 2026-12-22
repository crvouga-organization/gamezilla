import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { MultiplayerGame } from './game-state';
import { isFinished } from './game-state';
import { matchChoiceOf } from './match-choice';
import { winnersOf } from './matched-outcome';
import { rateMultiplayerRound } from './multiplayer-rating';
import { multiplayerOwner, multiplayerSides } from './multiplayer-roster';
import { MultiplayerRatingRepository } from './rating-repository';

type Score = 0 | 0.5 | 1;

function scoreOf(
  winners: readonly GameSide[],
  side: GameSide,
  opponent: GameSide
): Score {
  const won = winners.includes(side);
  if (won === winners.includes(opponent)) return 0.5;
  return won ? 1 : 0;
}

export async function rateFinishedGame(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number
): Promise<MultiplayerGame> {
  const control = matchChoiceOf(game.time_control);
  if (control === null || !isFinished(game.outcome)) return game;
  const ratings = new MultiplayerRatingRepository(tx);
  const sides = multiplayerSides(game);
  const winners = winnersOf(game.outcome);
  const owners = sides.map((side) => multiplayerOwner(game, side));
  const priorByOwner = await ratings.readMany(owners, control.ratingPool);
  const prior = owners.map((ownerId) =>
    present(priorByOwner.get(ownerId), 'priorByOwner.get(ownerId)')
  );
  const deltas: Partial<MultiplayerGame> = {};
  const updates: {
    readonly ownerId: string;
    readonly speed: typeof control.ratingPool;
    readonly rating: ReturnType<typeof rateMultiplayerRound>;
  }[] = [];
  for (const [index, side] of sides.entries()) {
    const player = present(prior[index], 'prior[index]');
    const results = sides.flatMap((opponent, other) => {
      if (other === index) return [];
      return [
        {
          opponent: present(prior[other], 'prior[other]'),
          score: scoreOf(winners, side, opponent),
        },
      ];
    });
    const next = rateMultiplayerRound(player, results);
    updates.push({
      ownerId: present(owners[index], 'owners[index]'),
      speed: control.ratingPool,
      rating: next,
    });
    Object.assign(deltas, {
      [`${side}_rating_diff`]: next.rating - player.rating,
    });
  }
  await ratings.writeMany(updates, nowMs);
  return { ...game, ...deltas };
}
