import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { isFinished, type MultiplayerGame } from './game-state';
import { matchChoiceOf, stakesOf } from './match-choice';
import { standInSides } from './match-turn-limit';
import { matchWinners } from './match-winners';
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

export function pairScore(
  game: Pick<MultiplayerGame, 'outcome' | 'winners' | 'stand_ins'>,
  side: GameSide,
  opponent: GameSide
): Score | null {
  const left = standInSides(game);
  if (left.includes(side)) return left.includes(opponent) ? null : 0;
  if (left.includes(opponent)) return 1;
  return scoreOf(matchWinners(game), side, opponent);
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
  const owners = sides.map((side) => multiplayerOwner(game, side));
  if (stakesOf(game) === 'casual') {
    await Promise.all(
      owners.map((ownerId) =>
        ratings.countCasual(ownerId, control.ratingPool, nowMs)
      )
    );
    return game;
  }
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
      const score = pairScore(game, side, opponent);
      return score === null
        ? []
        : [{ opponent: present(prior[other], 'prior[other]'), score }];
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
