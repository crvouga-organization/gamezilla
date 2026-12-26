import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  type GameRules,
  type GameSetups,
  type GameWinner,
  gameSides,
  type PlayedPosition,
  plainWinner,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { MultiplayerGame, MultiplayerSide } from './game-state';
import {
  awaitingSetups,
  bothHaveMoved,
  EVERYONE_LEFT,
  endMultiplayerGame,
  requireUnfinished,
  standInSides,
} from './game-state';
import {
  computerPlays,
  matchTurnLimit,
  settleMultiplayerClock,
  spendMultiplayerClock,
  stayedSides,
  turnDueMs,
  withStandIns,
  withTurnDue,
} from './multiplayer-clock';
import {
  drawsFromIds,
  multiplayerHandsRules,
  readMultiplayerHidden,
  resolveMultiplayerHand,
  saveMultiplayerHands,
} from './multiplayer-hands';
import { multiplayerOwner, multiplayerSideOf } from './multiplayer-roster';

function recordedAction(
  game: MultiplayerGame,
  proposal: string,
  held: { readonly setups: GameSetups | null; readonly hidden: string | null },
  rules: TurnGames
): { readonly action: string; readonly hidden: string | null } {
  const hands = multiplayerHandsRules(game, rules);
  if (hands !== undefined)
    return resolveMultiplayerHand(game, proposal, {
      hidden: held.hidden,
      hands,
    });
  const setups = held.setups;
  const setup = rules.forPosition(game.fen).setup;
  if (setup === undefined) return { action: proposal, hidden: null };
  if (awaitingSetups(game) || setups === null)
    throw new MutationError(
      'CHESS_SETUP_UNFINISHED',
      'Both setups must be chosen before the first move.'
    );
  const action = setup.resolve(game.fen, proposal, setups, 'reveal-on-victory');
  if (action === null)
    throw new MutationError(
      'CHESS_ILLEGAL_MOVE',
      'That multiplayer move is illegal.'
    );
  return { action, hidden: null };
}

function matchedOutcome(
  game: MultiplayerGame,
  played: PlayedPosition,
  rules: TurnGames
): MultiplayerGame['outcome'] {
  if (played.winner === null) return 'ongoing';
  const limit = matchTurnLimit(game, rules);
  const winner: GameWinner =
    limit === null || standInSides(game).length === 0
      ? played.winner
      : limit.winners(played.position, stayedSides(game));
  const plain = plainWinner(winner, gameSides(rules.forPosition(game.fen)));
  return typeof plain === 'string' ? plain : 'draw';
}

export type MultiplayerMove = {
  readonly game: MultiplayerGame;
  readonly hidden: string | null;
};

type MoveInput = {
  readonly actorId: string;
  readonly revision: number;
  readonly uci: string;
  readonly nowMs: number;
  readonly setups?: GameSetups | null;
  readonly hidden?: string | null;
};

function requireMoveTurn(
  game: MultiplayerGame,
  input: Pick<MoveInput, 'actorId' | 'revision'>
): void {
  if (input.revision !== game.revision)
    throw new MutationError(
      'CHESS_BOARD_CHANGED',
      'Your multiplayer board has changed.'
    );
  if (game.turn !== input.actorId)
    throw new MutationError(
      'CHESS_NOT_YOUR_TURN',
      'It is not your multiplayer turn.'
    );
  if (multiplayerSideOf(game, input.actorId) === null)
    throw new MutationError(
      'CHESS_MATCHED_ONLY',
      'Only matched people can play.'
    );
}

function requireTurns(game: MultiplayerGame, rules: TurnGames): GameRules {
  const turns = rules.turnsForPosition(game.fen);
  if (turns === undefined)
    throw new MutationError(
      'GAME_CONTINUOUS_CONTROLS',
      'Use the game controls to play this game.'
    );
  return turns;
}

function assertMatchedMove(
  turns: GameRules,
  revision: number,
  played: PlayedPosition
) {
  const next = gameSides(turns)[revision + 1];
  if (played.winner !== null) return;
  if (next !== undefined && played.turn !== next)
    throw new Error('Matched opening must give every seat a first move');
  if (turns.hands?.commit?.sides(played.position).length)
    throw new Error('Matched play cannot enter a private commitment phase');
}

function movedGame(
  game: MultiplayerGame,
  input: Pick<MoveInput, 'actorId' | 'nowMs'>,
  played: PlayedPosition,
  rules: TurnGames
): MultiplayerGame {
  const turns = requireTurns(game, rules);
  if (turns.matchedInitial) assertMatchedMove(turns, game.revision, played);
  const offerWasMine = game.draw_offer_by === input.actorId;
  const moved: MultiplayerGame = {
    ...spendMultiplayerClock(game, input.nowMs),
    outcome: matchedOutcome(game, played, rules),
    reason: played.reason,
    fen: played.position,
    pgn: played.history,
    revision: game.revision + 1,
    draw_offer_by: offerWasMine ? input.actorId : '',
    draw_votes: offerWasMine ? (game.draw_votes ?? null) : null,
    turn: multiplayerOwner(game, played.turn),
  };
  if (moved.outcome !== 'ongoing')
    return endMultiplayerGame(moved, moved.outcome, moved.reason ?? '');
  const limit = matchTurnLimit(game, rules);
  return limit === null ? moved : withTurnDue(moved, limit, input.nowMs);
}

export function playMultiplayerMove(
  stored: MultiplayerGame,
  input: MoveInput,
  rules: TurnGames
): MultiplayerMove {
  const game = settleMultiplayerClock(stored, input.nowMs, rules);
  requireUnfinished(game);
  requireMoveTurn(game, input);
  const recorded = recordedAction(
    game,
    input.uci,
    { setups: input.setups ?? null, hidden: input.hidden ?? null },
    rules
  );
  const played = requireTurns(game, rules).play(
    game.fen,
    recorded.action,
    game.pgn,
    []
  );
  if (played === null)
    throw new MutationError(
      'CHESS_ILLEGAL_MOVE',
      'That multiplayer move is illegal.'
    );
  return {
    game: movedGame(game, input, played, rules),
    hidden: recorded.hidden,
  };
}

type StandInPorts = {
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
  { tx, nowMs, createId, rules }: StandInPorts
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
  ports: StandInPorts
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
  ports: StandInPorts
): MultiplayerGame | Promise<MultiplayerGame> {
  return matchTurnLimit(game, ports.rules) === null
    ? settleMultiplayerClock(game, ports.nowMs, ports.rules)
    : settleTurn(game, ports);
}
