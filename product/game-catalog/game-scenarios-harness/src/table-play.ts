import { present } from '@platform/assert-shared/present';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { gameSessionHand } from '@product/game-session-shared/game-session-hands';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { drawTalkAfterMove } from './draw-offer';
import type { Attempt, Table } from './table';
import { currentGame, deviceOf, personAt, send, tableText } from './table';

export type Turn = {
  readonly kind: 'move' | 'commit';
  readonly side: GameSide;
};

export function openTurns(table: Table): readonly Turn[] {
  const game = currentGame(table.state);
  if (game.status !== 'active') return [];
  return game.awaiting.length > 0
    ? game.awaiting.map((side) => ({ kind: 'commit', side }))
    : [{ kind: 'move', side: game.turn }];
}

export function ownHand(table: Table, side: GameSide): string | null {
  const { state } = deviceOf(table, personAt(table, side));
  return gameSessionHand(state, currentGame(state), side);
}

export function offersTo(table: Table, side: GameSide): readonly string[] {
  const { fen } = currentGame(table.state);
  const { hands, legal } = table.room.rules;
  if (hands === undefined) return legal(fen);
  const hand = ownHand(table, side);
  return hand === null ? [] : hands.proposals(fen, hand);
}

export function isOffered(
  table: Table,
  turn: Turn,
  action: string
): boolean | null {
  const { fen } = currentGame(table.state);
  const { hands, setup, legal } = table.room.rules;
  if (setup !== undefined)
    return setup.canPropose?.(fen, action) ?? legal(fen).includes(action);
  if (hands === undefined) return legal(fen).includes(action);
  const hand = ownHand(table, turn.side) ?? '';
  if (turn.kind === 'move')
    return hands.proposals(fen, hand).includes(action) ? true : null;
  return (
    hands.commit !== undefined &&
    'commitment' in hands.commit.accept(fen, turn.side, hand, action)
  );
}

export function inputFor(
  table: Table,
  kind: Turn['kind'],
  action: string,
  shift = 0
): GameSessionInput {
  const ply = Math.max(0, currentGame(table.state).moves.length + shift);
  return kind === 'move'
    ? { operation: 'move', uci: action, ply }
    : { operation: 'commit', commitment: action, ply };
}

function follow(table: Table, before: GameSession): void {
  const after = currentGame(table.state);
  if (after.moves.length <= before.moves.length) return;
  const last = present(after.moves.at(-1), 'an added move');
  const side = before.awaiting.length > 0 ? null : before.turn;
  table.drawTalk = drawTalkAfterMove(
    table.drawTalk,
    side === null ? null : before[side].person
  );
  table.plies.push({
    side,
    action: last.uci,
    label: last.san,
    before: before.fen,
    after: after.fen,
    turn: after.turn,
    finished: after.status === 'completed',
    outcome: after.outcome,
  });
}

export type Trial = {
  readonly kind: string;
  readonly person: string;
  readonly side: GameSide | null;
  readonly input: GameSessionInput;
  readonly expected: Attempt['expected'];
};

function textOf(input: GameSessionInput): string {
  if (input.operation === 'move') return input.uci;
  if (input.operation === 'commit') return input.commitment;
  return input.operation;
}

export function tryOn(table: Table, trial: Trial): boolean {
  const game = currentGame(table.state);
  const before = tableText(table);
  const reply = send(table, trial.person, trial.input);
  if (reply.accepted) {
    follow(table, game);
    table.latest = { person: trial.person, input: trial.input };
  }
  table.attempts.push({
    ...reply,
    kind: trial.kind,
    side: trial.side,
    text: `${trial.person} ${trial.input.operation} ${textOf(trial.input)}`,
    expected: trial.expected,
    finishedBefore: game.status !== 'active',
    before,
    after: tableText(table),
    decision: JSON.stringify(currentGame(table.state)),
    added: currentGame(table.state).moves.length - game.moves.length,
  });
  table.note = reply.accepted ? trial.kind : reply.reason;
  return reply.accepted;
}

export function playOffered(
  table: Table,
  kind: string,
  choose: (turn: Turn, offers: readonly string[]) => string
): boolean {
  const turn = openTurns(table)[0];
  if (turn === undefined) return false;
  const offers = offersTo(table, turn.side);
  if (offers.length === 0) return false;
  for (const offer of offers.slice(0, 40)) table.seen.add(offer);
  return tryOn(table, {
    kind,
    person: personAt(table, turn.side),
    side: turn.side,
    input: inputFor(table, turn.kind, choose(turn, offers)),
    expected: 'accepted',
  });
}
