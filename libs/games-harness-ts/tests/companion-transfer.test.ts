import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof actorUi>>;

async function boardState(ui: Ui, id: string, lastMove: string) {
  const board = 'companion-analysis-board';
  if (id === 'chess') {
    const probe = present(await ui.get(board + '-probe').text(), 'chess board');
    const state: unknown = JSON.parse(probe);
    if (
      !state ||
      typeof state !== 'object' ||
      !('fen' in state) ||
      typeof state.fen !== 'string'
    )
      throw new Error('Missing chess position');
    return state.fen;
  }
  if (id === 'connect-four')
    return present(await ui.get(board).text(), 'disc layout');
  const pawn = ui.get(board + '-action-' + lastMove);
  return present(await pawn.attribute('data-identity'), 'pawn on ' + lastMove);
}

async function shareAlternative(ui: Ui, id: string, labels: readonly string[]) {
  for (const _move of labels) await ui.get('game-history-review-back').tap();
  await ui.get('companion-analysis-open').tap();
  const recorded = ui.get('companion-analysis-recorded');
  await recorded.tap();
  await ui.get('companion-analysis-legal').tap();
  const choice = ui.get('companion-analysis-choice');
  const reply = present(await choice.text(), 'alternative reply');
  expect(reply).not.toBe(labels[1]);
  await choice.tap();
  const first = present(labels[0], 'first move');
  const line = first + ' · ' + reply;
  const path = ui.get('companion-analysis-path');
  await path.expect.text(line);
  const board = await boardState(ui, id, reply);
  await ui.get('companion-line-share').tap();
  const code = present(await ui.get('companion-line-code').text(), 'line code');
  await ui.get('companion-analysis-undo').tap();
  await recorded.tap();
  await path.expect.text(labels.slice(0, 2).join(' · '));
  await ui.get('companion-analysis-close').tap();
  return { code, first, line, board, reply };
}

async function openCode(ui: Ui, code: string) {
  const input = ui.get('companion-line-input');
  await input.clear();
  await input.input(code);
  await ui.get('companion-line-invalid').expect.hidden();
  await ui.get('companion-line-open').tap();
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' opens a shared alternative from another ply without saving or changing the replay', async () => {
    await using s = await openConformanceHarness();
    const { fixtures } = turnConformanceGameOf({ id }, 'shared variations');
    await s.apply(establishGameSession, id, {
      history: fixtures.firstSideVictory,
    });
    await s.apply(openGameHistory, 'alice');
    await s.apply(openGameHistoryRecord, 'alice');
    const ui = await s.read(actorUi, 'alice');
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    const position = () => s.read(gameHistoryReviewPosition, 'alice');
    const final = present(await position(), 'finished replay');
    const labels = fixtures.firstSideVictoryLabels;
    const shared = await shareAlternative(ui, id, labels.slice(-3));
    await ui.get('game-history-review-first').tap();
    const start = present(await position(), 'starting position');
    await ui.get('companion-analysis-open').tap();
    await ui.get('companion-analysis-recorded').tap();
    await ui.get('companion-line-share').tap();
    const path = ui.get('companion-analysis-path');
    const opening = present(labels[0], 'opening move');
    const board = await boardState(ui, id, opening);
    const other = id === 'chess' ? 'connect-four' : 'chess';
    const wrongGame = shared.code.replace(
      JSON.stringify(id),
      JSON.stringify(other)
    );
    for (const invalid of [shared.code.slice(0, -1), wrongGame]) {
      await openCode(ui, invalid);
      await ui.get('companion-line-invalid').expect.visible();
      await path.expect.text(opening);
      expect(await boardState(ui, id, opening)).toBe(board);
      await ui.get('companion-analysis-recorded').expect.visible();
    }
    await openCode(ui, shared.code);
    await ui.get('companion-line-invalid').expect.hidden();
    await path.expect.text(shared.line);
    expect(await boardState(ui, id, shared.reply)).toBe(shared.board);
    await ui.get('companion-analysis-recorded').expect.hidden();
    await ui.get('companion-line-save').expect.visible();
    await ui.get('companion-line-saved').expect.hidden();
    await ui.get('companion-analysis-undo').tap();
    await path.expect.text(shared.first);
    await ui.get('companion-analysis-next').tap();
    await path.expect.text(shared.line);
    await ui.get('companion-analysis-close').tap();
    expect(await position()).toBe(start);
    await ui.get('game-history-review-last').tap();
    expect(await position()).toBe(final);
  }, 120_000);
}
