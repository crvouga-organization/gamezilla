import { expect, test } from 'bun:test';
import { BATTLESHIP_HARNESS_GAME } from '@libs/battleship-harness-ts/battleship-harness-game';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { openConformanceHarness } from './conformance-world';

async function comparison(ui: Awaited<ReturnType<typeof actorUi>>) {
  await ui.get('game-history-board-review-shots').tap();
  await ui.get('game-history-board-review-close').expect.visible();
  const doc = new DOMParser().parseFromString(
    (await ui.snapshotHtml()) ?? '',
    'text/html'
  );
  const dialog = doc
    .querySelector('[data-testid="game-history-board-review-close"]')
    ?.closest('[role="dialog"]');
  if (!dialog?.textContent) throw new Error('Expected shot comparison dialog');
  expect(dialog.textContent).toContain('Shot comparison');
  return dialog.textContent;
}

function expectTotals(text: string, shots: readonly string[]) {
  const misses = shots.filter((shot) => shot.endsWith(' miss')).length;
  const sunk = shots.filter((shot) => shot.endsWith(' sunk')).length;
  expect(text).toContain(
    `${shots.length - misses} hits · ${misses} misses · ${sunk} sunk`
  );
}

test('Battleship history compares public shots only up to the displayed move', async () => {
  await using s = await openConformanceHarness();
  const game = BATTLESHIP_HARNESS_GAME;
  await s.apply(establishGameSession, game.shared.id, {
    history: game.fixtures.firstSideVictory,
  });
  const { current } = await s.read(gameSessionView, 'alice');
  if (current?.status !== 'completed')
    throw new Error('Expected completed Battleship game');
  const shots: readonly string[] = current.moves.map((move) => move.san);
  expect(shots).toEqual(game.fixtures.firstSideVictoryLabels);
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const first = ui.get('game-history-review-first');
  const summary = ui.get('game-history-review-move');
  await first.tap();
  await summary.expect.text('No moves yet', { exact: false });
  await ui.get('game-history-board-review-shots').expect.hidden();
  await ui.get('game-history-review-last').tap();
  await summary.expect.text('Move 33 of 33', { exact: false });
  const final = await comparison(ui);
  expectTotals(
    final,
    shots.filter((_, i) => i % 2 === 0)
  );
  expectTotals(
    final,
    shots.filter((_, i) => i % 2 === 1)
  );
  expect(final).toContain('Blue fleet · 100% hit rate');
  expect(final).toContain('Red fleet · 0% hit rate');
  expect(final).toContain(
    'Round 33 · Blue fleet · Single · G10 sank the Destroyer'
  );
  await ui.get('game-history-board-review-close').tap();
  await first.tap();
  await ui.get('game-history-review-forward').tap();
  await summary.expect.text('Move 1 of 33', { exact: false });
  const early = await comparison(ui);
  expect(early).toContain('Round 1 · Blue fleet · Single · F2 hit');
  expect(early).toContain('1 hit · 0 misses · 0 sunk');
  expect(early).toContain('No shots fired');
  expect(early).not.toMatch(
    /Round 33|G10|A2|Carrier|Cruiser|Destroyer|Submarine|fleet:/
  );
  await ui.get('game-history-board-review-close').tap();
  await ui.get('game-history-board-review-close').expect.hidden();
}, 120_000);
