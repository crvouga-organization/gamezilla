import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { RoomState } from '@platform/room-shared/types';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { GameSessionCommitmentsAttr } from '@product/game-session-shared/game-session-commitments';
import {
  GameSessionHandsAttr,
  gameSessionHidden,
} from '@product/game-session-shared/game-session-hands';
import { gameSessionOutcome } from '@product/game-session-shared/game-session-outcome';
import { GameSessionSetupsAttr } from '@product/game-session-shared/game-session-setup';
import { nextPick } from './draws';
import type { Attempt, Ply, Table } from './table';
import { currentGame, deviceOf, seatedSides, WATCHER } from './table';
import {
  mustAccept,
  mustRefuse,
  PROVEN,
  tableInvariant,
  told,
} from './table-claim';
import { DRAW_INVARIANT } from './table-draws';
import { offersTo, openTurns, ownHand } from './table-play';

const TURN_TRICKS: readonly string[] = [
  'watcher',
  'other side',
  'again',
  'early',
];

type Answer = Pick<Ply, 'after' | 'turn' | 'label' | 'finished' | 'outcome'>;

function answer(rules: GameRules, table: Table, ply: number): Answer | null {
  const at = table.plies[ply];
  if (at === undefined) return null;
  const actions = table.plies.slice(0, ply).map(({ action }) => action);
  const played = rules.play(at.before, at.action, '', actions);
  return played === null
    ? null
    : {
        after: played.position,
        turn: played.turn,
        label: played.label,
        finished: played.winner !== null,
        outcome:
          played.winner === null
            ? ''
            : gameSessionOutcome(
                played.winner,
                String(played.reason),
                seatedSides(table)
              ),
      };
}

function sameAnswers(table: Table): void {
  const count = table.plies.length;
  if (count === 0) return;
  for (const ply of new Set([count - 1, nextPick(count) % count])) {
    const at = table.plies[ply];
    if (at === undefined) continue;
    const { after, turn, label, finished, outcome } = at;
    const now = JSON.stringify(answer(table.room.rules, table, ply));
    const first = JSON.stringify({ after, turn, label, finished, outcome });
    if (now !== first)
      throw new BrokenContract(
        'the rules answer an earlier move differently now',
        `move ${String(ply + 1)} (${at.action}) first gave ${first} and now gives ${now}`
      );
  }
}

function replayed(
  table: Table,
  actions: readonly string[],
  ply: number
): string {
  try {
    return table.room.rules.replay(actions, ply, currentGame(table.state).fen);
  } catch (cause) {
    return `the error "${cause instanceof Error ? cause.message : String(cause)}"`;
  }
}

function rebuilt(table: Table): void {
  const actions = table.plies.map(({ action }) => action);
  const count = actions.length;
  if (count === 0) return;
  for (const ply of new Set([count, nextPick(count) % count])) {
    if (ply === 0) continue;
    const reached = table.plies[ply - 1]?.after;
    const again = replayed(table, actions, ply);
    if (again !== reached)
      throw new BrokenContract(
        'replaying the move list does not give the position on the board',
        `replaying ${String(ply)} of ${actions.join(' ')} gives ${again}, the game showed ${String(reached)}`
      );
  }
}

function readersAgree(table: Table): void {
  const own = JSON.stringify(currentGame(table.state));
  for (const [reader, { state }] of table.devices) {
    const shown = JSON.stringify(currentGame(state));
    if (shown !== own)
      throw new BrokenContract(
        'a reader is shown another game than the one that is kept',
        `${reader} is shown ${shown} instead of ${own}`
      );
  }
}

function secretsHeldBy(view: RoomState, id: string): readonly string[] {
  const hands = GameSessionHandsAttr.from(view)[id];
  return [
    ...(hands?.hidden === undefined ? [] : ['the hidden state']),
    ...Object.keys(hands?.hands ?? {}).map((side) => `${side}'s hand`),
    ...Object.keys(GameSessionSetupsAttr.from(view)[id] ?? {}).map(
      (side) => `${side}'s setup`
    ),
    ...Object.keys(GameSessionCommitmentsAttr.from(view)[id]?.sides ?? {}).map(
      (side) => `${side}'s choice`
    ),
  ];
}

function publicText(view: RoomState): string {
  const { fen, moves } = currentGame(view);
  return `${fen}\n${moves.map(({ uci, san }) => `${uci} ${san}`).join('\n')}`;
}

const TELLING = 8;

function secretsStay(table: Table): void {
  const game = currentGame(table.state);
  for (const [reader, { state }] of table.devices) {
    const own = seatedSides(table).find((side) => game[side].person === reader);
    const others = secretsHeldBy(state, game.id).filter(
      (secret) => own === undefined || !secret.startsWith(`${own}'s `)
    );
    if (others.length > 0)
      throw new BrokenContract(
        'someone was sent a secret that is not theirs',
        `${reader} was sent ${others.join(', ')}`
      );
  }
  const hands = table.room.rules.hands;
  const hidden = gameSessionHidden(table.state, game);
  if (hands === undefined || hidden === null) return;
  const shown = publicText(deviceOf(table, WATCHER).state);
  for (const side of seatedSides(table)) {
    const hand = hands.hand(hidden, side);
    if (hand.length >= TELLING && shown.includes(hand))
      throw new BrokenContract(
        'the public game shows a hand that is still held',
        `${side} holds ${hand}`
      );
  }
}

function predictionHolds(table: Table): void {
  for (const attempt of table.attempts) {
    const { prediction, accepted, decision } = attempt;
    if (prediction === 'nothing') continue;
    if (prediction.startsWith('failed: '))
      throw new BrokenContract(
        'the device failed while it showed a move',
        `${told(attempt)}, but the device ${prediction}`
      );
    if (prediction.startsWith('refused: ')) {
      if (accepted)
        throw new BrokenContract(
          'the device refused a move the server accepts',
          `${told(attempt)}, but the device had ${prediction}`
        );
      continue;
    }
    if (!accepted)
      throw new BrokenContract(
        'the device showed a move the server refuses',
        told(attempt)
      );
    if (prediction !== decision)
      throw new BrokenContract(
        'the device showed another game than the server decided',
        `${attempt.text}: the device showed ${prediction}, the game became ${decision}`
      );
  }
}

function endedStays(table: Table): void {
  for (const attempt of table.attempts)
    if (attempt.finishedBefore && attempt.accepted)
      throw new BrokenContract(
        'a finished game took another move',
        told(attempt)
      );
  const game = currentGame(table.state);
  const last = table.plies.at(-1);
  if (last?.finished !== true) return;
  if (game.status !== 'completed' || game.outcome !== last.outcome)
    throw new BrokenContract(
      'the result of a finished game changed',
      `the game ended with ${last.outcome} and now shows ${game.status} ${game.outcome}`
    );
  if (last.outcome === 'draw') return;
  const offered = table.room.rules.legal(game.fen);
  if (offered.length > 0)
    throw new BrokenContract(
      'a won game still offers moves',
      offered.join(' ')
    );
}

function recordShowsEveryMove(table: Table): void {
  if (table.attempts.length > 0 && table.attempts.every(isWithoutMove)) return;
  const actions = table.plies.map(({ action }) => action);
  const { fen } = currentGame(table.state);
  const record = table.room.rules
    .moves(fen, '', actions)
    .map(({ label, before, after }) => JSON.stringify([label, before, after]));
  const played = table.plies.map(({ label, before, after }) =>
    JSON.stringify([label, before, after])
  );
  const [longer, shorter] =
    record.length < played.length ? [played, record] : [record, played];
  const at = longer.findIndex((entry, ply) => entry !== shorter[ply]);
  if (at !== -1)
    throw new BrokenContract(
      'the record of the game is not what was played',
      `move ${String(at + 1)} is shown as ${record[at] ?? 'nothing'} instead of ${played[at] ?? 'nothing'}`
    );
}

function isWithoutMove({ added }: Attempt): boolean {
  return added === 0;
}

function movesAddUp(table: Table): void {
  for (const attempt of table.attempts)
    if (attempt.added > 1 || (attempt.added !== 0 && !attempt.accepted))
      throw new BrokenContract(
        'one command did not add exactly one move',
        `${told(attempt)} and added ${String(attempt.added)} moves`
      );
  const listed = currentGame(table.state).moves.map(({ uci }) => uci);
  const played = table.plies.map(({ action }) => action);
  if (listed.join('\n') !== played.join('\n'))
    throw new BrokenContract(
      'the move list is not the list of accepted moves',
      `it shows ${listed.join(' ')}, but ${played.join(' ')} was played`
    );
}

function oneOwner(table: Table): void {
  const { rules } = table.room;
  const { fen } = currentGame(table.state);
  if (!rules.recognizes(fen))
    throw new BrokenContract(
      'the rules do not recognize their own position',
      fen
    );
  for (const other of HARNESS_GAMES) {
    const { registration, id } = other.shared;
    if (id === table.game.shared.id) continue;
    if (registration.rules.recognizes(fen))
      throw new BrokenContract(
        'another game claims this position',
        `${id} recognizes ${fen}`
      );
    const start = registration.rules.initial();
    if (rules.recognizes(start))
      throw new BrokenContract(
        'the rules claim a position of another game',
        `${start} belongs to ${id}`
      );
  }
}

const TABLE_CONTRACTS =
  'product/game-catalog/game-scenarios-harness/tests/table-contracts.test.ts';
const TURNS = 'product/play/specs/game-turns.feature';

export const TURN_INVARIANTS: readonly SystemInvariant<Table>[] = [
  tableInvariant({
    ...PROVEN,
    id: 'game.only-the-side-to-move-plays',
    contract:
      'A move by someone watching, by another side, or for a position that is no longer on the board is refused.',
    basis: TURNS,
    evidence: 'who tried what, and that it was accepted',
    check: (table) => mustRefuse(table, TURN_TRICKS),
  }),
  tableInvariant({
    ...PROVEN,
    id: 'game.only-offered-moves-are-accepted',
    contract:
      'An action the rules do not offer in this position is refused, however it is spelled.',
    basis: TURNS,
    evidence: 'the action that was accepted',
    check: (table) =>
      mustRefuse(table, [
        'misspelled',
        'foreign',
        'repeated action',
        'earlier offer',
      ]),
  }),
  tableInvariant({
    ...PROVEN,
    guarantee: 'liveness',
    id: 'game.offered-moves-are-accepted',
    contract:
      'Every action the rules offer to the side to move is accepted when that side plays it.',
    basis: TURNS,
    evidence: 'the offered action and why it was refused',
    check: (table) =>
      mustAccept(table, [
        'move',
        'known',
        'misspelled',
        'foreign',
        'repeated action',
        'earlier offer',
      ]),
  }),
  tableInvariant({
    ...PROVEN,
    guarantee: 'transaction',
    id: 'game.refused-moves-change-nothing',
    contract:
      'A refused move leaves the game and what everyone sees unchanged.',
    basis: TURNS,
    evidence: 'the refused action and what changed',
    check: (table) => {
      for (const attempt of table.attempts)
        if (!attempt.accepted && attempt.before !== attempt.after)
          throw new BrokenContract(
            'a refused move changed the game',
            told(attempt)
          );
    },
  }),
  tableInvariant({
    ...PROVEN,
    guarantee: 'transaction',
    id: 'game.every-move-is-listed-once',
    contract:
      'The move list holds exactly the accepted moves, each once and in order.',
    basis: TURNS,
    evidence: 'the listed moves and the accepted ones',
    check: movesAddUp,
  }),
  tableInvariant({
    ...PROVEN,
    id: 'game.finished-games-stay-finished',
    contract:
      'A finished game accepts no further move, its result never changes, and a won position offers no move.',
    basis: 'product/play/specs/game-session-completion.feature',
    evidence: 'the result before and after, or the move still offered',
    check: endedStays,
  }),
  tableInvariant({
    ...PROVEN,
    guarantee: 'liveness',
    severity: 'high',
    id: 'game.running-games-offer-a-move',
    contract:
      'While a game is under way, every side that has to act is offered at least one action.',
    basis: TURNS,
    evidence: 'the position with nothing to play',
    check: (table) => {
      for (const { side } of openTurns(table).slice(0, 1))
        if (offersTo(table, side).length === 0)
          throw new BrokenContract(
            'a side has to act and is offered nothing',
            `${side} at ${currentGame(table.state).fen}`
          );
    },
  }),
  tableInvariant({
    ...PROVEN,
    id: 'game.readers-agree',
    contract:
      'Everyone at the table and everyone watching is shown the same position, turn, move list and result.',
    basis: TURNS,
    evidence: 'the reader and both versions of the game',
    check: readersAgree,
  }),
  tableInvariant({
    ...PROVEN,
    id: 'game.move-list-rebuilds-the-position',
    contract:
      'Replaying the first moves of a game gives the position that was on the board after them.',
    basis:
      'product/play/specs/game-history.feature: reviewing a move shows the board after that move',
    evidence: 'the moves and both positions',
    check: rebuilt,
  }),
  tableInvariant({
    ...PROVEN,
    severity: 'high',
    id: 'game.the-record-shows-every-move',
    contract:
      'The record of a game shows each accepted move once, with its label, the position before it and the one after it.',
    basis:
      'product/play/game-session-harness/src/game-rules-laws.ts: the moves shown are the accepted actions, labelled as they were played',
    evidence: 'the first entry that differs from what was played',
    check: recordShowsEveryMove,
  }),
  DRAW_INVARIANT,
  tableInvariant({
    ...PROVEN,
    id: 'game.same-history-same-answer',
    contract:
      'Asking the rules again about an earlier move of this game gives the same position, turn, label and result, whatever was asked in between.',
    basis: TABLE_CONTRACTS,
    evidence: 'the move and both answers',
    check: sameAnswers,
  }),
  tableInvariant({
    ...PROVEN,
    severity: 'high',
    id: 'game.positions-belong-to-one-game',
    contract:
      'Every position belongs to one registered game: its own rules recognize it and the rules of no other game do.',
    basis: TABLE_CONTRACTS,
    evidence: 'the position and the game that claims it, or that does not',
    check: oneOwner,
  }),
  tableInvariant({
    ...PROVEN,
    severity: 'high',
    id: 'game.prediction-equals-authority',
    contract:
      'What a device shows before the server answers is what the server then decides, and it refuses nothing the server accepts.',
    basis: TABLE_CONTRACTS,
    evidence: 'the predicted game and the decided one',
    check: predictionHolds,
  }),
];

export const HAND_INVARIANT = tableInvariant({
  ...PROVEN,
  id: 'game.players-see-their-current-hand',
  contract:
    'During play each player sees the hand the room has dealt to their side, including after a move or restart.',
  basis: 'product/play/game-session-shared/tests/dealt-hands.test.ts',
  evidence: 'the side whose displayed hand differs from the current deal',
  check: (table) => {
    const game = currentGame(table.state);
    if (game.status !== 'active') return;
    const hidden = gameSessionHidden(table.state, game);
    const { hands } = table.room.rules;
    if (hidden === null || hands === undefined)
      throw new BrokenContract('no current deal', game.id);
    for (const side of seatedSides(table))
      if (ownHand(table, side) !== hands.hand(hidden, side))
        throw new BrokenContract('a player sees the wrong hand', side);
  },
});

export const SECRET_INVARIANT = tableInvariant({
  ...PROVEN,
  id: 'game.secrets-stay-with-their-owner',
  contract:
    'A hand, a private setup or a secret choice reaches only the person it belongs to.',
  basis: 'product/play/specs/secret-choices.feature',
  evidence: 'the reader and what they were sent',
  check: secretsStay,
});

export const BOT_INVARIANT = tableInvariant({
  ...PROVEN,
  severity: 'high',
  id: 'game.bots-play-offered-moves',
  contract: 'The action a bot chooses for the side to move is accepted.',
  basis: TURNS,
  evidence: 'the bot action and why it was refused',
  check: (table) => mustAccept(table, ['bot']),
});

export const UNDO_INVARIANT = tableInvariant({
  ...PROVEN,
  severity: 'high',
  id: 'game.undo-restores-the-position',
  contract:
    'When everyone agrees to take back the last move, the position, the turn and the move list are those from before it.',
  basis: TABLE_CONTRACTS,
  evidence: 'the position before the move and after taking it back',
  check: (table) => {
    mustAccept(table, ['undo']);
    for (const { expected, shown } of table.undone)
      if (
        shown.fen !== expected.before ||
        shown.turn !== expected.side ||
        shown.moves.length !== table.plies.length ||
        shown.moves.some(
          ({ uci, san }, index) =>
            uci !== table.plies[index]?.action ||
            san !== table.plies[index]?.label
        )
      )
        throw new BrokenContract(
          'taking back a move does not bring back the position before it',
          `taking back ${expected.action} shows ${shown.fen} with ${shown.turn} to move instead of ${expected.before} with ${String(expected.side)} to move, moves ${JSON.stringify(shown.moves)}`
        );
  },
});
