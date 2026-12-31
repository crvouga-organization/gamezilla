import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  historyFile,
  openHistoryFile,
  splitArchive,
} from '@product/game-session-client/history-files';
import type { GameHistoryRecord } from '@product/game-session-client/use-game-records';
import {
  isSimulationHarnessGame,
  isTurnHarnessGame,
  type TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import {
  playedRulesOf,
  publicPosition,
  recordedLine,
} from '@product/game-session-harness/played-rules';
import { Chess } from 'chess.js';
import fc from 'fast-check';
import { present } from './present-value';

const games = HARNESS_GAMES.filter(isTurnHarnessGame);
const chess = present(
  games.find((g) => g.shared.id === 'chess'),
  'chess'
);
function record(
  game: TurnHarnessGame,
  actions: readonly string[],
  position: string
): GameHistoryRecord {
  const rules = game.shared.turnGame.rules;
  return {
    id: 'private-id',
    participants: gameSides(rules).map((side) => ({
      side,
      person: 'private-' + side,
      bot: false,
      local: false,
    })),
    matched: true,
    position,
    moves: rules.moves(position, '', actions),
    setup: 'private-setup',
    hand: 'private-hand',
    result: 'won',
    winners: ['white'],
    endedAt: '2026-12-29T00:00:00Z',
    reason: 'private-reason',
    pgn: 'private-encoded-history',
  };
}

function roundTrip(game: TurnHarnessGame, row: GameHistoryRecord) {
  const view = game.client.presentation;
  const text = historyFile(view, [row]);
  expect(text).not.toContain('private-');
  const reopened = present(
    openHistoryFile(view, game.shared.turnGame.rules, text),
    'reopened game'
  );
  expect(
    reopened.moves.map(({ action, label }) => ({ action, label }))
  ).toEqual(row.moves.map(({ action, label }) => ({ action, label })));
  expect(reopened.winners).toEqual(['white']);
  expect(reopened.participants.every((p) => !p.person)).toBe(true);
  return text;
}
for (const game of games) {
  test(
    game.label + ' exports only public play and opens the same moves',
    () => {
      const proposals = game.fixtures.firstSideVictory;
      const actions = recordedLine(game, proposals);
      const final = publicPosition(
        playedRulesOf(game, 'review').replay(proposals, proposals.length)
      );
      const row = record(game, actions, final);
      const text = roundTrip(game, row);
      for (const fleet of Object.values(game.fixtures.setups ?? {}))
        expect(text).not.toContain(fleet);
      if (game.fixtures.setups) expect(text).not.toContain('~');
      expect(
        splitArchive(
          historyFile(game.client.presentation, [row, row]),
          game.client.presentation
        )
      ).toEqual([text.trim(), text.trim()]);
    }
  );
}
test('PGN survives both an independent strict reader and local replay', () => {
  assertProperty(
    'legal PGN round trip',
    fc.property(fc.array(fc.nat(), { maxLength: 32 }), (choices) => {
      const board = new Chess();
      for (const choice of choices) {
        const legal = board.moves();
        if (!legal.length) break;
        board.move(present(legal[choice % legal.length], 'legal move'));
      }
      const actions = board.history({ verbose: true }).map((m) => m.lan);
      const text = roundTrip(chess, record(chess, actions, board.fen()));
      const independent = new Chess();
      independent.loadPgn(text, { strict: true });
      expect(independent.history()).toEqual(board.history());
      expect(independent.getHeaders()).toMatchObject({
        White: '?',
        Black: '?',
        Result: '1-0',
        Date: '2026.12.29',
      });
    }),
    { maxRuns: 30 }
  );
});
test('corrupt files never throw or open a partial game', () => {
  for (const game of games) {
    const read = (text: string) =>
      openHistoryFile(
        game.client.presentation,
        game.shared.turnGame.rules,
        text
      );
    for (const text of [
      '',
      '1.e4 e5 2.Ke9',
      '[Result "1-0"]\n\n1.d4 0-1',
      '{"version":1}',
      'x'.repeat(300000),
    ])
      expect(read(text)).toBeNull();
    assertProperty(
      'invalid file',
      fc.property(fc.string(), (text) =>
        expect(() => read('!' + text)).not.toThrow()
      )
    );
  }
});

test('a custom position with Black to play promotes at the original move number', () => {
  const game = chess.client.presentation;
  const text =
    '[SetUp "1"]\n[FEN "7k/8/8/8/8/8/2p5/7K b - - 0 42"]\n\n42... c1=Q+ 0-1';
  const row = present(
    openHistoryFile(game, chess.shared.turnGame.rules, text),
    'promotion'
  );
  const pgn = historyFile(game, [row]);
  expect(pgn).toContain('42... c1=Q+ 0-1');
  const independent = new Chess();
  independent.loadPgn(pgn, { strict: true });
  expect(independent.fen()).toEqual(row.position);
  expect(row.moves[0]?.side).toBe('black');
});

test('tampering with a plain game or using the wrong mode fails closed', () => {
  const game = present(
    games.find((g) => g.shared.id === 'connect-four'),
    'connect four'
  );
  const rules = game.shared.turnGame.rules;
  const actions = game.fixtures.firstSideVictory;
  const row = record(game, actions, rules.replay(actions, actions.length));
  const view = game.client.presentation;
  const data = JSON.parse(historyFile(view, [row]));
  if (
    !data ||
    typeof data !== 'object' ||
    !('moves' in data) ||
    !Array.isArray(data.moves)
  )
    throw new Error('Expected a game history with a move list');
  for (const bad of [
    { version: 2 },
    { game: 'chess' },
    { moves: [] },
    { winners: ['unknown'] },
    { endedAt: 'invalid' },
    { position: 'c4:invalid' },
    { moves: [{ action: '0', label: 'forged' }, ...data.moves.slice(1)] },
  ]) {
    expect(
      openHistoryFile(view, rules, JSON.stringify({ ...data, ...bad }))
    ).toBeNull();
  }
});

for (const game of HARNESS_GAMES.filter(isSimulationHarnessGame)) {
  test(
    game.label + ' keeps the public snapshot without inventing turns',
    () => {
      const view = game.client.presentation;
      const rules = game.shared.registration.rules;
      const row = {
        position: rules.initial(),
        moves: [],
        result: 'aborted' as const,
        winners: [],
        endedAt: null,
      };
      expect(
        openHistoryFile(view, rules, historyFile(view, [row]))
      ).toMatchObject(row);
    }
  );
}
