import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { splitCommittedProposal } from '@product/game-session-harness/played-rules';
import { gameSessionHidden } from '@product/game-session-shared/game-session-hands';
import type { Table } from '../src/table';
import {
  currentGame,
  mustSend,
  openTable,
  personAt,
  seatedSides,
  send,
  WATCHER,
} from '../src/table';
import { TABLE_ACTIONS } from '../src/table-actions';
import { seatEveryone, tableInput } from '../src/table-opening';
import { inputFor, openTurns, ownHand } from '../src/table-play';
import { TURN_GAMES } from '../src/targets';

const registry = createTurnGames(
  HARNESS_GAMES.map(({ shared }) => shared.registration)
);

function publicGame({
  shared: {
    turnGame: { rules },
  },
}: TurnHarnessGame) {
  return rules.setup === undefined && rules.hands === undefined;
}

async function seated(game: TurnHarnessGame, check: (table: Table) => void) {
  const session = await virtualTimeRuntime().open(1);
  try {
    const table = openTable(session, game, {});
    seatEveryone(table, tableInput(null));
    check(table);
  } finally {
    await session.dispose();
  }
}

function play(table: Table, proposal: string) {
  for (const action of splitCommittedProposal(proposal) ?? [proposal]) {
    const { side, kind } = present(
      openTurns(table)[0],
      'a turn before the end of the fixture'
    );
    const reply = send(
      table,
      personAt(table, side),
      inputFor(table, kind, action)
    );
    expect(reply.accepted).toBe(true);
    const decided = currentGame(table.state);
    expect(reply.prediction).toBe(
      publicGame(table.game) ? JSON.stringify(decided) : 'nothing'
    );
  }
  return currentGame(table.state);
}

for (const game of TURN_GAMES) {
  const {
    id,
    turnGame: { rules, capabilities },
  } = game.shared;
  const { firstSideVictory, firstSideVictoryLabels } = game.fixtures;

  test(`${id} agrees with device predictions, recognizes each position uniquely and repeats earlier answers after unrelated queries`, async () => {
    await seated(game, (table) => {
      expect(registry.forPosition(currentGame(table.state).fen).id).toBe(id);
      const proposal = present(firstSideVictory[0], 'a known opening');
      if (publicGame(game)) {
        const refused = send(table, WATCHER, inputFor(table, 'move', proposal));
        expect(refused.accepted).toBe(false);
        expect(refused.prediction).toStartWith('refused: ');
      }
      const records = [];
      for (const move of firstSideVictory) {
        const before = currentGame(table.state);
        const after = play(table, move);
        expect(registry.forPosition(after.fen).id).toBe(id);
        const action = present(
          after.moves.at(-1),
          'the public action after resolution'
        ).uci;
        const prefix = before.moves.map(({ uci }) => uci);
        const answer = present(
          rules.play(before.fen, action, '', prefix),
          'an accepted action'
        );
        expect(answer.position).toBe(after.fen);
        expect(answer.turn).toBe(after.turn);
        expect(answer.label).toBe(
          present(
            firstSideVictoryLabels[prefix.length],
            'a label for each move'
          )
        );
        expect(answer.winner).toBe(
          prefix.length + 1 === firstSideVictory.length ? 'white' : null
        );
        records.push({ position: before.fen, action, prefix, answer });
      }
      for (const { position, action, prefix, answer } of records.reverse()) {
        expect(rules.play(position, '', '', prefix)).toBeNull();
        expect(rules.play(position, action, '', prefix)).toEqual(answer);
      }
    });
  });

  if (rules.hands !== undefined) {
    // Regression for #5870 (word-tiles-4; same sequence in #5869, #5871,
    // #5188): after a server restart re-reads state through JSON, a
    // rematch must still move every device to the new deal.
    test(`${id} deals the rematch hands to every device after a server restart`, async () => {
      await seated(game, (table) => {
        const act = (name: string, ...args: number[]) => {
          present(
            TABLE_ACTIONS.find((action) => action.name === name),
            name
          ).act(table, ...(args as never[]));
        };
        act('agreeDraw');
        act('restart', 0);
        act('rematch', 0);
        const gameState = currentGame(table.state);
        expect(gameState.status).toBe('active');
        const hidden = present(
          gameSessionHidden(table.state, gameState),
          'a current deal after the rematch'
        );
        for (const side of seatedSides(table))
          expect(ownHand(table, side)).toBe(
            present(rules.hands, 'dealt hands').hand(hidden, side)
          );
      });
    });
  }

  if (!publicGame(game) || !capabilities['vs-human']?.localPlayers) continue;
  test(`${id} restores the complete earlier move list, turn and position only after unanimous approval`, async () => {
    await seated(game, (table) => {
      const [first, second] = firstSideVictory;
      const before = play(table, present(first, 'an opening'));
      const after = play(table, present(second, 'a reply'));
      const ply = after.moves.length;
      expect(ply).toBe(2);
      mustSend(table, personAt(table, before.turn), {
        operation: 'requestUndo',
        ply,
      });
      const other = before.sides.filter((side) => side !== before.turn);
      for (const side of other) {
        expect(currentGame(table.state).moves).toEqual(after.moves);
        expect(currentGame(table.state).fen).toBe(after.fen);
        mustSend(table, personAt(table, side), {
          operation: 'approveUndo',
          ply,
        });
      }
      for (const { state } of [table, ...table.devices.values()]) {
        const restored = currentGame(state);
        expect(restored.fen).toBe(before.fen);
        expect(restored.turn).toBe(before.turn);
        expect(restored.moves).toEqual(before.moves);
      }
    });
  });
}
