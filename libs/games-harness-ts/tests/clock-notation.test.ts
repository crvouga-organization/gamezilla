import { expect, test } from 'bun:test';
import {
  bothBoards,
  move,
  resignedBySecond,
} from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { copiedMultiplayerText } from '@libs/game-matchmaking-harness-ts/multiplayer-game-record';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { Chess } from 'chess.js';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';
import { firstMoves, pairedAt, victoryMoveAt } from './steps/matched-game';

function blitz(s: OpenHarness): HarnessWorld {
  return {
    s,
    memo: new Map(),
    calls: [],
    ctx: {
      packageName: '@libs/games-harness-ts',
      featureUri: 'clock-notation',
      featureName: 'Matched game history',
      scenarioName: 'Copy a rated Chess replay',
      scenarioLine: 0,
      tags: [],
      testId: 'clock-notation',
      variant: { id: 'chess', label: 'Chess' },
    },
  };
}

function time(ms: number) {
  const seconds = ((ms % 60_000) / 1000).toFixed(3).padStart(6, '0');
  return `0:0${Math.floor(ms / 60_000)}:${seconds}`;
}

async function playRatedGame(w: HarnessWorld) {
  await pairedAt(w, 'alice', 'bob', '5+0');
  await firstMoves(w);
  let game = await bothBoards(w);
  expect([game.white_ms, game.black_ms]).toEqual([300_000, 300_000]);
  const comments = [];
  for (const [i, delay] of [7_231, 11_543, 1_079, 2_105].entries()) {
    const actor = i % 2 === 0 ? 'alice' : 'bob';
    const balance = i % 2 === 0 ? 'white_ms' : 'black_ms';
    const before = present(game[balance], 'starting balance');
    await w.s.advanceTime(delay);
    const reply = await move(w, actor, victoryMoveAt(w, i + 2));
    expect(reply.result.ok).toBe(true);
    game = await bothBoards(w, (next) => next.revision === i + 3);
    const remaining = present(game[balance], 'remaining balance');
    const spent = before - remaining;
    expect(spent).toBeGreaterThanOrEqual(delay);
    comments.push({
      fen: game.fen,
      comment: `[%clk ${time(remaining)}] [%emt ${time(spent)}]`,
    });
  }
  await w.s.advanceTime(4_000);
  expect((await resignedBySecond(w)).outcome).toBe('white');
  return comments;
}

async function copyReplay(s: OpenHarness) {
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-board').expect.visible();
  await ui.get('game-session-commands').tap();
  const copy = ui.get('game-history-copy-notation');
  await copy.tap();
  await copy.expect.text('Notation copied');
  return present(await s.read(copiedMultiplayerText, 'alice'), 'copied PGN');
}

test('Chess replay copies measured clocks after their moves and skips both grace plies', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const expected = await playRatedGame(blitz(s));
  const record = new Chess();
  record.loadPgn(await copyReplay(s), { strict: true });
  expect(record.getHeaders()).toMatchObject({
    Event: 'Multiplayer chess',
    TimeControl: '300+0',
    Result: '1-0',
  });
  expect(record.history()).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6']);
  expect(record.getComments()).toEqual(expected);
}, 120_000);
