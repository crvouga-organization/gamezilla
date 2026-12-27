import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { ownGameSessionCommitment } from '@product/game-session-shared/game-session-commitments';
import { ownGameSessionHand } from '@product/game-session-shared/game-session-hands';
import { gameSessionPositionAt } from '@product/game-session-shared/game-session-position';
import { ownGameSessionSetup } from '@product/game-session-shared/game-session-setup';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { drawsFrom } from './draws';
import { afterGameFault } from './recovery';
import type { Table } from './table';
import { currentGame, deviceOf, personAt, send } from './table';
import { inputFor, offersTo, openTurns } from './table-play';
import { openRoom, reread } from './table-room';

function reopened(table: Table): Table {
  const room = () => openRoom(table.game.shared, table.fault);
  return {
    ...table,
    room: room(),
    state: reread(table.state),
    devices: new Map(
      [...table.devices].map(([reader, { state }]) => [
        reader,
        { room: room(), state: reread(state) },
      ])
    ),
    random: drawsFrom(table.sent),
  };
}

function checkViews(table: Table): void {
  const game = currentGame(table.state);
  const sessions = JSON.stringify(GameSessionsAttr.from(table.state));
  for (const [reader, { state }] of table.devices)
    if (JSON.stringify(GameSessionsAttr.from(state)) !== sessions)
      throw new BrokenContract(
        'a reopened reader is missing part of the public game or its history',
        `${reader} at revision ${String(game.revision)}`
      );
  for (const side of game.sides) {
    const person = game[side].person;
    const { state } = deviceOf(table, person);
    for (const [required, own, kind] of [
      [
        game.status === 'active' && table.room.rules.hands !== undefined,
        ownGameSessionHand,
        'hand',
      ],
      [game.setupReady?.includes(side), ownGameSessionSetup, 'setup'],
      [game.committed.includes(side), ownGameSessionCommitment, 'choice'],
    ] as const) {
      if (!required) continue;
      const kept = own(table.state, game, person);
      if (kept === null || kept !== own(state, game, person))
        throw new BrokenContract(
          'a player cannot recover their private information',
          `${side} lost their ${kind} at revision ${String(game.revision)}`
        );
    }
  }
}

function continueTurn(table: Table): void {
  const before = currentGame(table.state);
  const turns = openTurns(table);
  if (turns.length === 0) return;
  for (const { side, kind } of turns) {
    const action = offersTo(table, side)[0];
    if (
      action === undefined ||
      !send(table, personAt(table, side), inputFor(table, kind, action))
        .accepted
    )
      throw new BrokenContract(
        'the next player cannot continue the reopened game',
        `${side} at revision ${String(before.revision)}`
      );
  }
  const after = currentGame(table.state);
  const ply = before.moves.length;
  if (
    after.moves.length !== ply + 1 ||
    JSON.stringify(after.moves.slice(0, ply)) !==
      JSON.stringify(before.moves) ||
    gameSessionPositionAt(after, ply, table.room.games) !== before.fen ||
    gameSessionPositionAt(after, ply + 1, table.room.games) !== after.fen
  )
    throw new BrokenContract(
      'the next turn did not extend the restored record by one move',
      `after ${String(ply)} moves the record has ${String(after.moves.length)}`
    );
  checkViews(table);
}

export const TABLE_RECOVERY = afterGameFault<Table>({
  id: 'game.reopened-table-keeps-play',
  scope:
    'the reopened server, all players and the watcher after a restart or retry',
  contract:
    'Everyone recovers the same game and history, players keep their own hands and private decisions, and the next turn extends the game by one reviewable move.',
  basis:
    'product/play/specs/game-turns.feature, game-history.feature, secret-choices.feature, product/play/game-session-shared/tests/private-setup.test.ts and product/play/game-session-shared/tests/dealt-hands.test.ts',
  evidence:
    'the affected reader, private decision or move count at the recovered turn',
  check: (surface) => {
    const table = reopened(surface);
    const game = currentGame(table.state);
    if (
      gameSessionPositionAt(game, game.moves.length, table.room.games) !==
        game.fen ||
      JSON.stringify(GameSessionsAttr.from(table.state)) !==
        JSON.stringify(GameSessionsAttr.from(surface.state))
    )
      throw new BrokenContract(
        'reopening the table changed the game or its record',
        `at revision ${String(game.revision)}`
      );
    checkViews(table);
    continueTurn(table);
  },
});
