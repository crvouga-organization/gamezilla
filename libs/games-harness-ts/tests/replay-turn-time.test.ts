import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { makeGameSessionMove } from '@libs/game-session-harness-ts/game-session-moves';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import type { TurnTime } from '@libs/game-session-shared-ts/game-session-times';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

async function startFriendly(s: OpenHarness, id: string, timed: boolean) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', id);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('friend-device-local').tap();
  await ui.get(timed ? 'friend-time-3+2' : 'friend-time-none').tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();
  return ui;
}

async function resignAndReplay(s: OpenHarness) {
  const ui = await s.read(actorUi, 'alice');
  await s.advanceTime(5_000);
  await ui.get('game-session-resign-now').tap();
  await ui.get('game-session-resign-confirm').tap();
  await ui.get('game-session-resign-done').tap();
  const game = present(
    (await s.read(gameSessionView, 'alice')).current,
    'result'
  );
  expect(game.status).toBe('completed');
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-board').expect.visible();
  return game;
}

async function playAndRecord(
  s: OpenHarness,
  id: string,
  moves: readonly string[],
  timed: boolean
) {
  const session = await s.read(gameSessionView, 'alice');
  let game = present(session.current, id);
  expect(game.white.person).toBe(session.myId);
  expect(game.minutes).toBe(timed ? 3 : 0);
  expect(game.increment).toBe(timed ? 2 : 0);
  const positions = [game.fen];
  const timings: TurnTime[] = [];
  const delays = [8_500, 1_537, 10_023, 13_317, 7_011];
  for (const [index, move] of moves.entries()) {
    const before = game;
    const side = before.turn;
    const delay = present(delays[index], move);
    await s.advanceTime(delay);
    expect((await s.read(gameSessionView, 'alice')).gates['move']).toBe(true);
    await s.apply(makeGameSessionMove, 'alice', id, move);
    game = present((await s.read(gameSessionView, 'alice')).current, id);
    positions.push(game.fen);
    expect(present(game.moves[index], move).uci).toBe(move);
    if (!timed) continue;
    const remainingMs = game.remaining[side];
    const spentMs =
      before.remaining[side] + before.increment * 1_000 - remainingMs;
    expect(spentMs).toBeGreaterThanOrEqual(delay);
    expect(spentMs).toBe(
      present(game.turnStartedAt, 'next turn') -
        present(before.turnStartedAt, 'current turn')
    );
    timings.push({ side, spentMs, remainingMs });
  }
  const finished = await resignAndReplay(s);
  expect(finished.moves).toEqual(game.moves);
  return { timings, positions };
}

function clock(ms: number) {
  const seconds = ((ms % 60_000) / 1_000).toFixed(3).padStart(6, '0');
  return `${Math.floor(ms / 60_000)}:${seconds}`;
}

function longestTurn(timings: readonly TurnTime[], side: GameSide) {
  const turns = timings.filter((time) => time.side === side);
  const spentMs = Math.max(...turns.map((time) => time.spentMs));
  const target = present(
    turns.find((time) => time.spentMs === spentMs),
    side
  );
  return { spentMs, ply: timings.indexOf(target) + 1 };
}

async function checkLongestTurns(
  s: OpenHarness,
  timings: readonly TurnTime[],
  sideLabel: (side: GameSide) => string,
  checkPly: (ply: number) => Promise<void>
) {
  const ui = await s.read(actorUi, 'alice');
  for (const side of new Set(timings.map((time) => time.side))) {
    const { ply, spentMs } = longestTurn(timings, side);
    await ui.get('game-history-longest').tap();
    const jump = ui.get('game-history-longest-' + side);
    await jump.expect.text(
      `${sideLabel(side)} · Move ${ply} · ${clock(spentMs)}`
    );
    await jump.tap();
    await checkPly(ply);
    if (ply < timings.length) await ui.get('game-history-review-last').tap();
  }
}

async function checkPersonalLongest(
  s: OpenHarness,
  timings: readonly TurnTime[],
  checkPly: (ply: number) => Promise<void>
) {
  const ui = await s.read(actorUi, 'alice');
  const own = longestTurn(timings, 'white');
  expect(own.ply).toBe(3);
  expect(own.spentMs).toBeLessThan(longestTurn(timings, 'black').spentMs);
  await ui.get('game-session-commands').tap();
  await ui.get('game-history-review-back-to-list').tap();
  await ui.get('history-compare').tap();
  await ui.get('history-time-left').tap();
  await ui.get('history-longest-turns').tap();
  const first = ui.get('history-turn-1');
  await first.expect.text(`Move ${own.ply} ·`, { exact: false });
  await first.expect.text(`Spent ${clock(own.spentMs)}`, { exact: false });
  await ui.get('history-turn-2').expect.hidden();
  await first.tap();
  await ui.get('game-history-board').expect.visible();
  await checkPly(own.ply);
}

test.each([
  {
    id: 'chess',
    moves: ['e2e4', 'c7c5', 'g1f3', 'b8c6', 'd2d4'],
    timed: true,
  },
  { id: 'quoridor-hill', moves: ['e2', 'a4', 'e8', 'i4', 'e3'], timed: true },
  { id: 'chess', moves: ['e2e4', 'c7c5'], timed: false },
])(
  '$id replay follows the selected turn and its recorded balance (timed=$timed)',
  async ({ id, moves, timed }) => {
    await using s = await openConformanceHarness({ mode: 'fast' });
    const ui = await startFriendly(s, id, timed);
    const { timings, positions } = await playAndRecord(s, id, moves, timed);
    const { presentation } = turnConformanceGameOf(
      { id },
      'replay clock'
    ).client;
    const longest = ui.get('game-history-longest');
    const timing = ui.get('game-history-move-clock');
    const checkPly = async (ply: number) => {
      expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
        present(positions[ply], 'position at ply ' + ply)
      );
      if (!timed || ply < moves.length) await longest.expect.hidden();
      if (ply < moves.length)
        await ui.get('game-history-review-clock').expect.hidden();
      if (!timed || ply === 0) {
        await timing.expect.hidden();
        return;
      }
      const recorded = present(timings[ply - 1], 'recorded turn');
      const label = presentation.sideLabel(recorded.side);
      await timing.expect.text(
        `${label} · Spent ${clock(recorded.spentMs)} · After move ${clock(recorded.remainingMs)}`
      );
    };
    await checkPly(moves.length);
    if (timed)
      await checkLongestTurns(s, timings, presentation.sideLabel, checkPly);
    await ui.get('game-history-review-first').tap();
    await checkPly(0);
    for (let ply = 1; ply <= moves.length; ply++) {
      await ui.get('game-history-review-forward').tap();
      await checkPly(ply);
    }
    await ui.get('game-history-review-back').tap();
    await checkPly(moves.length - 1);
    if (timed && id === 'chess')
      await checkPersonalLongest(s, timings, checkPly);
  },
  120_000
);
