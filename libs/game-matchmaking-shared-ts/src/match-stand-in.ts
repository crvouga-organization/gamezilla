import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { playMultiplayerMove } from './game';
import type { MultiplayerGame, MultiplayerSide } from './game-state';
import {
  bothHaveMoved,
  endMultiplayerGame,
  requireUnfinished,
} from './game-state';
import { EVERYONE_LEFT } from './match-presence';
import {
  computerPlays,
  matchTurnLimit,
  standInSides,
  stayedSides,
  turnDueMs,
  withStandIns,
  withTurnDue,
} from './match-turn-limit';
import { settleMultiplayerClock } from './multiplayer-clock';
import {
  drawsFromIds,
  multiplayerHandsRules,
  readMultiplayerHidden,
  saveMultiplayerHands,
} from './multiplayer-hands';
import { multiplayerSideOf } from './multiplayer-roster';

type Ports = {
  readonly tx: SqlTx;
  readonly nowMs: number;
  readonly createId: () => string;
  readonly rules: TurnGames;
};

export function handToComputer(
  game: MultiplayerGame,
  side: MultiplayerSide
): MultiplayerGame {
  requireUnfinished(game);
  const handed = {
    ...withStandIns(game, [...standInSides(game), side]),
    draw_offer_by: '',
    draw_votes: null,
  };
  const stayed = stayedSides(handed);
  assert.ok(stayed.length > 0, 'a matched game keeps one person to the end');
  if (stayed.length > 1) return handed;
  return bothHaveMoved(handed)
    ? endMultiplayerGame(
        handed,
        present(stayed[0], 'the seat that stayed'),
        EVERYONE_LEFT
      )
    : endMultiplayerGame(handed, 'aborted', EVERYONE_LEFT);
}

export function leaveSeat(
  game: MultiplayerGame,
  person: string,
  at: { readonly nowMs: number; readonly rules: TurnGames }
): MultiplayerGame {
  requireUnfinished(game);
  if (computerPlays(game, person))
    throw new MutationError(
      'CHESS_SEAT_LEFT',
      'A computer player is already playing your side.'
    );
  const side = present(multiplayerSideOf(game, person), 'the leaving side');
  const handed = handToComputer(game, side);
  const limit = matchTurnLimit(handed, at.rules);
  return limit === null || handed.turn !== person
    ? handed
    : withTurnDue(handed, limit, at.nowMs);
}

export function takeSeatBack(
  game: MultiplayerGame,
  person: string,
  at: { readonly nowMs: number; readonly rules: TurnGames }
): MultiplayerGame {
  requireUnfinished(game);
  if (!computerPlays(game, person))
    throw new MutationError(
      'CHESS_SEAT_NOT_TAKEN',
      'You are already playing your own side.'
    );
  const side = present(multiplayerSideOf(game, person), 'the returning side');
  const back = withStandIns(
    game,
    standInSides(game).filter((other) => other !== side)
  );
  const limit = matchTurnLimit(back, at.rules);
  return limit === null || back.turn !== person
    ? back
    : withTurnDue(back, limit, at.nowMs);
}

async function playForSeat(
  game: MultiplayerGame,
  side: MultiplayerSide,
  { tx, nowMs, createId, rules }: Ports
): Promise<MultiplayerGame> {
  const hands = multiplayerHandsRules(game, rules);
  const [hidden] = await Promise.all([
    hands === undefined
      ? Promise.resolve(null)
      : readMultiplayerHidden(tx, game.id),
    rules.turnsForPosition(game.fen)?.prepare?.() ?? Promise.resolve(),
  ]);
  const hand =
    hands === undefined || hidden === null ? null : hands.hand(hidden, side);
  const bots = rules.capability(rules.forPosition(game.fen).id, 'vs-bot')?.bots;
  const uci = present(
    bots?.choose?.(game.fen, 'medium', drawsFromIds(createId), hand),
    'the computer player finds a play whenever the seat has the turn'
  );
  const moved = playMultiplayerMove(
    game,
    { actorId: game.turn, revision: game.revision, uci, nowMs, hidden },
    rules
  );
  if (moved.hidden !== null)
    await saveMultiplayerHands(tx, moved.game, {
      hidden: moved.hidden,
      rules,
      nowMs,
    });
  return moved.game;
}

async function settleTurn(
  game: MultiplayerGame,
  ports: Ports
): Promise<MultiplayerGame> {
  const limit = present(matchTurnLimit(game, ports.rules), 'a turn limit');
  if (game.outcome !== 'ongoing' || game.paused_at_ms !== null) return game;
  const due = turnDueMs(game);
  if (due === null) return withTurnDue(game, limit, ports.nowMs);
  if (ports.nowMs < due) return game;
  const side = present(
    multiplayerSideOf(game, game.turn),
    'the side whose turn ran out'
  );
  const handed = standInSides(game).includes(side)
    ? game
    : handToComputer(game, side);
  return handed.outcome === 'ongoing'
    ? playForSeat(handed, side, ports)
    : handed;
}

export function settleMatchedGame(
  game: MultiplayerGame,
  ports: Ports
): MultiplayerGame | Promise<MultiplayerGame> {
  return matchTurnLimit(game, ports.rules) === null
    ? settleMultiplayerClock(game, ports.nowMs, ports.rules)
    : settleTurn(game, ports);
}
