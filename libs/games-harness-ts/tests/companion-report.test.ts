import { expect, test } from 'bun:test';
import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import {
  gameSystem,
  openGameHarness,
} from '@libs/game-session-harness-ts/game-system';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

const reports = [
  { id: 'chess', side: 'white', grade: 'book', plies: [1, 3] },
  { id: 'connect-four', side: 'black', grade: 'excellent', plies: [2, 4] },
  { id: 'quoridor', side: 'black', grade: 'best', plies: [4, 6, 8, 10, 12] },
  { id: 'quoridor-hill', side: 'blue', grade: 'mistake', plies: [4, 8] },
] as const;

async function jumpByGrade(
  ui: Awaited<ReturnType<typeof actorUi>>,
  { side, grade, plies }: (typeof reports)[number],
  atPly: (ply: number) => Promise<void>
) {
  const report = ui.get('companion-review-report');
  const count = ui.get(`review-grade-${side}-${grade}`);
  for (const ply of [...plies, plies[0]]) {
    await ui.get('companion-review-open').tap();
    await report.expect.visible();
    await count.expect.text(String(plies.length));
    await count.tap();
    await report.expect.hidden();
    await atPly(ply);
  }
  if (grade === 'best' || grade === 'mistake') {
    await count.tap();
    await atPly(plies[1]);
    await report.expect.hidden();
  }
}

for (const fixture of reports) {
  const { id } = fixture;
  test(id +
    ' opens the report on a finished game and keeps the selected move when reopening or seeking', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'postgame analysis');
    const history = game.fixtures.firstSideVictory;
    const rules = playedRulesOf(game);
    const atPly = async (ply: number) => {
      expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
        publicPosition(rules.replay(history, ply))
      );
    };
    await s.apply(establishGameSession, game.shared.id, { history });
    await s.apply(openGameHistory, 'alice');
    await s.apply(openGameHistoryRecord, 'alice');
    const ui = await s.read(actorUi, 'alice');
    const report = ui.get('companion-review-report');
    const start = ui.get('companion-review-start');
    const reopen = ui.get('companion-review-open');
    await report.expect.visible();
    await s.advanceTime(2_000);
    await start.expect.visible();
    await ui.key('escape');
    await report.expect.hidden();
    await atPly(history.length);
    await jumpByGrade(ui, fixture, atPly);
    await ui.get('game-history-review-last').tap();
    await atPly(history.length);
    await reopen.tap();
    await start.tap();
    await report.expect.hidden();
    await atPly(1);
    await ui.get('game-history-review-forward').tap();
    await atPly(2);
    await reopen.tap();
    await report.expect.visible();
    await ui.key('escape');
    await atPly(2);
    await ui.get('game-session-commands').tap();
    await ui.get('game-history-find-position').tap();
    await ui.get('game-history-record').tap();
    await s.advanceTime(2_000);
    await reopen.expect.visible();
    await report.expect.hidden();
    await atPly(2);
    await reopen.tap();
    await start.expect.visible();
    await ui.key('escape');
    await atPly(2);
  }, 120_000);
}

function flakyCompanionClient(
  game: ReturnType<typeof turnConformanceGameOf>,
  consumeFailure: () => boolean
) {
  const { client, shared } = game;
  const load = present(client.presentation.companion, 'chess companion');
  return defineGameClient({
    shared,
    title: client.title,
    caption: client.caption,
    subtitle: () => client.caption,
    puzzles: present(client.puzzles, 'chess puzzles'),
    presentation: {
      ...client.presentation,
      companion: () =>
        new Promise((resolve) => {
          if (!consumeFailure()) {
            resolve(load());
            return;
          }
          throw new Error('Companion unavailable');
        }),
    },
  });
}

test('chess retries a failed analysis without losing the chosen move', async () => {
  const game = turnConformanceGameOf({ id: 'chess' }, 'analysis retry');
  const { shared } = game;
  let failNext = false;
  const flaky = flakyCompanionClient(game, () => {
    if (!failNext) return false;
    failNext = false;
    return true;
  });
  const system = gameSystem(
    'chess-analysis-retry',
    [{ ...game, client: flaky }],
    {
      knownPuzzles: true,
    }
  );
  await using s = await openGameHarness(system);
  const history = game.fixtures.firstSideVictory;
  await s.apply(establishGameSession, shared.id, { history });
  await s.apply(openGameHistory, 'alice');
  failNext = true;
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const retry = ui.get('companion-review-retry');
  const report = ui.get('companion-review-report');
  await retry.expect.visible();
  await report.expect.hidden();
  await ui.get('companion-review-open').expect.hidden();
  await ui.get('companion-analysis-open').expect.hidden();
  await ui.get('game-history-review-back').tap();
  const position = publicPosition(
    playedRulesOf(game).replay(history, history.length - 1)
  );
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
  await retry.tap();
  await s.advanceTime(2_000);
  await retry.expect.hidden();
  await report.expect.hidden();
  await ui.get('companion-analysis-open').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
  await ui.get('companion-review-open').tap();
  await ui.get('companion-review-start').tap();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
    publicPosition(playedRulesOf(game).replay(history, 1))
  );
}, 120_000);
