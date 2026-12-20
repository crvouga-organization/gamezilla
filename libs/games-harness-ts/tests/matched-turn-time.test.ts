import { expect, test } from 'bun:test';
import {
  bothBoards,
  move,
  resignedBySecond,
} from '@libs/game-matchmaking-harness-ts/matched-game-world';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import { pairedAt } from './steps/matched-game';

function blitz(s: OpenHarness): HarnessWorld {
  return {
    s,
    memo: new Map(),
    calls: [],
    ctx: {
      packageName: '@libs/games-harness-ts',
      featureUri: 'matched-turn-time',
      featureName: 'Matched game history',
      scenarioName: 'Review a rated Chess game',
      scenarioLine: 0,
      tags: [],
      testId: 'matched-turn-time',
      variant: { id: 'chess', label: 'Chess' },
    },
  };
}

function measuredTurn(
  before: MultiplayerGame,
  after: MultiplayerGame,
  delay: number
) {
  const white = before.turn === before.white_id;
  const key = white ? 'white_ms' : 'black_ms';
  const remaining = present(after[key], 'remaining clock');
  const spent = present(before[key], 'starting clock') - remaining;
  if (after.revision <= 2) {
    expect([after.white_ms, after.black_ms]).toEqual([300_000, 300_000]);
    expect(spent).toBe(0);
    return null;
  }
  expect(spent).toBeGreaterThanOrEqual(delay);
  expect(spent).toBe(
    present(after.clock_at_ms, 'next turn') -
      present(before.clock_at_ms, 'start')
  );
  return { side: white ? 'white' : 'black', spent, remaining } as const;
}

async function finishBlitz(w: HarnessWorld) {
  const chess = turnConformanceGameOf({ id: 'chess' }, 'timed game');
  let game = await pairedAt(w, 'alice', 'bob', '5+0');
  const turns = [];
  const delays = [2_000, 3_000, 7_231, 11_543, 1_079, 2_105];
  for (const [index, delay] of delays.entries()) {
    const before = game;
    const actor = index % 2 === 0 ? 'alice' : 'bob';
    const uci = present(chess.fixtures.firstSideVictory[index], 'move');
    await w.s.advanceTime(delay);
    expect((await move(w, actor, uci)).result.ok).toBe(true);
    game = await bothBoards(w, (next) => next.revision === index + 1);
    turns.push({ position: game.fen, time: measuredTurn(before, game, delay) });
  }
  await w.s.advanceTime(4_000);
  const result = await resignedBySecond(w);
  expect(result.outcome).toBe('white');
  expect(result.reason).toBe('resignation');
  expect(result.white_rating_diff).not.toBeNull();
  expect(result.black_rating_diff).not.toBeNull();
  expect(result.fen).toBe(game.fen);
  expect(present(result.white_ms, 'final')).toBeLessThan(
    present(game.white_ms, 'after last move')
  );
  return turns;
}

async function openReplay(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  await s.apply(openGameHistoryRecord, actor);
  const ui = await s.read(actorUi, actor);
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-board').expect.visible();
  return ui;
}

function clock(ms: number) {
  const seconds = ((ms % 60_000) / 1_000).toFixed(3).padStart(6, '0');
  return `${Math.floor(ms / 60_000)}:${seconds}`;
}

async function checkReplay(
  s: OpenHarness,
  actor: 'alice' | 'bob',
  turns: Awaited<ReturnType<typeof finishBlitz>>
) {
  const ui = await openReplay(s, actor);
  const timing = ui.get('game-history-move-clock');
  const { presentation } = turnConformanceGameOf(
    { id: 'chess' },
    'replay'
  ).client;
  const check = async (turn: (typeof turns)[number]) => {
    expect(await s.read(gameHistoryReviewPosition, actor)).toBe(turn.position);
    if (!turn.time) return timing.expect.hidden();
    const { side, spent, remaining } = turn.time;
    await timing.expect.text(
      `${presentation.sideLabel(side)} · Spent ${clock(spent)} · After move ${clock(remaining)}`
    );
  };
  await check(present(turns.at(-1), 'final position'));
  await ui.get('game-history-review-first').tap();
  await timing.expect.hidden();
  for (const turn of turns) {
    await ui.get('game-history-review-forward').tap();
    await check(turn);
  }
  const side = actor === 'alice' ? 'white' : 'black';
  const ply = actor === 'alice' ? 3 : 4;
  const turn = present(turns[ply - 1], 'longest move');
  const time = present(turn.time, 'longest time');
  const jump = ui.get('game-history-longest-' + side);
  await ui.get('game-history-longest').tap();
  await jump.expect.text(
    `${presentation.sideLabel(side)} · Move ${ply} · ${clock(time.spent)}`
  );
  await jump.tap();
  await check(turn);
  await ui.get('game-history-review-clock').expect.hidden();
}

test('rated Chess replay preserves both opening clocks and later thinking time', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const turns = await finishBlitz(blitz(s));
  await checkReplay(s, 'alice', turns);
  await checkReplay(s, 'bob', turns);
}, 120_000);
