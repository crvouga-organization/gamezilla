import { expect, test } from 'bun:test';
import {
  openGameHistory,
  reviewGameSessionMove,
} from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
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

type Ui = Awaited<ReturnType<typeof actorUi>>;
type Game = ReturnType<typeof turnConformanceGameOf>;

const sidesAfterThree = new Map([
  ['chess', 'Black'],
  ['connect-four', 'Yellow diamond'],
  ['quoridor', 'North gold diamond'],
  ['quoridor-hill', 'East black square'],
]);

async function reopenLine(ui: Ui, id: string) {
  const path = ui.get('companion-analysis-path');
  const variation = present(await path.text(), 'variation');
  const flip = ui.get('companion-analysis-flip');
  const board = ui.get('companion-analysis-board');
  if (id === 'chess') {
    await board.expect.visible();
    expect(await board.attribute('aria-label')).toContain('white facing you');
    await flip.tap();
    expect(await board.attribute('aria-label')).toContain('black facing you');
    await path.expect.text(variation);
  } else {
    await flip.expect.hidden();
  }
  await ui.get('companion-analysis-close').tap();
  await path.expect.hidden();
  await ui.get('companion-analysis-open').tap();
  await path.expect.text(variation);
  if (id === 'chess') {
    await board.expect.visible();
    expect(await board.attribute('aria-label')).toContain('black facing you');
  }
  await ui.get('companion-analysis-undo').tap();
  await ui.get('companion-analysis-reply').tap();
  await path.expect.text(variation);
  await ui.key('escape');
  return variation;
}

async function tryPawnBranch(ui: Ui, hill: boolean) {
  const pawn = (square: string) =>
    ui.get('companion-analysis-board-action-' + square);
  const alternative = hill ? 'h5' : 'e9';
  const name = hill ? 'East black square' : 'North gold diamond';
  await pawn(alternative).expect.visible();
  expect(await pawn('e4').attribute('aria-disabled')).toBe('true');
  await pawn(alternative).key('enter');
  const path = ui.get('companion-analysis-path');
  await path.expect.text(alternative);
  await ui.get('companion-analysis-recorded').expect.hidden();
  expect(await pawn(alternative).attribute('aria-label')).toContain(name);
  const south = hill ? 'e3' : 'e4';
  await pawn(south).key('enter');
  await path.expect.text(alternative + ' · ' + south);
  expect(await pawn(south).attribute('aria-label')).toContain(
    'South red circle'
  );
  await ui.get('companion-analysis-reset').tap();
}

async function returnToPawnBranch(ui: Ui, hill: boolean, recorded: string) {
  const path = ui.get('companion-analysis-path');
  const pawn = hill ? 'h5' : 'e9';
  await ui.get('companion-analysis-board-action-' + pawn).key('enter');
  await path.expect.text(pawn);
  await ui.get('companion-analysis-end').tap();
  await path.expect.text(hill ? 'h5 · e3' : 'e9 · e4');
  await ui.get('companion-analysis-reset').tap();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-analysis-next').tap();
  await path.expect.text(recorded);
  await ui.get('companion-analysis-reset').tap();
}

async function tryMiddle(ui: Ui, game: Game) {
  const ply = 3;
  const history = game.fixtures.firstSideVictory;
  const rules = playedRulesOf(game);
  const position = rules.replay(history, ply);
  const id = game.shared.id;
  for (let step = 0; step < ply; step++)
    await ui.get('game-history-review-forward').tap();
  await ui.get('companion-analysis-open').tap();
  const path = ui.get('companion-analysis-path');
  const turn = ui.get('companion-analysis-turn');
  const side = present(sidesAfterThree.get(id), 'side to move');
  await turn.expect.text(side + ' to move');
  if (id === 'quoridor' || id === 'quoridor-hill')
    await tryPawnBranch(ui, id === 'quoridor-hill');
  await ui.get('companion-analysis-recorded').tap();
  const label = present(
    game.fixtures.firstSideVictoryLabels[ply],
    'recorded move'
  );
  await path.expect.text(label);
  const undo = ui.get('companion-analysis-undo');
  if (history.length > ply + 1) {
    const reply = present(
      game.fixtures.firstSideVictoryLabels[ply + 1],
      'recorded reply'
    );
    await ui.get('companion-analysis-recorded').tap();
    await path.expect.text(label + ' · ' + reply);
    await undo.tap();
    await path.expect.text(label);
  }
  await undo.tap();
  await turn.expect.text(side + ' to move');
  if (id === 'quoridor' || id === 'quoridor-hill')
    await returnToPawnBranch(
      ui,
      id === 'quoridor-hill',
      game.fixtures.firstSideVictoryLabels.slice(ply, ply + 2).join(' · ')
    );
  await ui.get('companion-analysis-legal').tap();
  const choice = ui.get('companion-analysis-choice');
  const action = present(rules.legal(position)[0], 'legal action');
  const played = present(
    rules.play(position, action, '', history.slice(0, ply)),
    'legal move'
  );
  await choice.expect.text(played.label);
  await choice.tap();
  await path.expect.text(played.label);
  await choice.expect.hidden();
  await ui.key('escape');
  return publicPosition(position);
}

for (const id of [
  'chess',
  'connect-four',
  'quoridor',
  'quoridor-hill',
] as const) {
  test(id +
    ' can try a recommended reply, revisit the branch and leave the replay intact', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'line analysis');
    const history = game.fixtures.firstSideVictory;
    await s.apply(establishGameSession, game.shared.id, { history });
    await s.apply(openGameHistory, 'alice');
    await s.apply(openGameHistoryRecord, 'alice');
    const ui = await s.read(actorUi, 'alice');
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    const open = ui.get('companion-analysis-open');
    await open.tap();
    await ui.get('companion-analysis-recorded').tap();
    await ui.get('companion-analysis-ending').expect.visible();
    await ui.get('companion-analysis-suggest').expect.hidden();
    await ui.key('escape');
    await ui.get('game-history-review-first').tap();
    const original = await s.read(gameHistoryReviewPosition, 'alice');
    await open.tap();
    await ui.get('companion-analysis-recorded').tap();
    const path = ui.get('companion-analysis-path');
    const first = game.fixtures.firstSideVictoryLabels[0] ?? '';
    await path.expect.text(first);
    await ui.get('companion-analysis-suggest').tap();
    await ui.get('companion-analysis-reason').expect.visible();
    await ui.get('companion-analysis-play').tap();
    await path.expect.text(first + ' · ', { exact: false });
    await ui.get('companion-analysis-undo').tap();
    await path.expect.text(first);
    await ui.get('companion-analysis-reply').tap();
    await path.expect.text(first + ' · ', { exact: false });
    const variation = await reopenLine(ui, id);
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(original);
    const middle = await tryMiddle(ui, game);
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(middle);
    await ui.get('game-history-review-first').tap();
    await open.tap();
    await path.expect.text(variation);
    await ui.key('escape');
  }, 120_000);
}

test('active play keeps post-game analysis unavailable', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'chess', { history: ['e2e4', 'e7e5'] });
  const ui = await s.read(actorUi, 'alice');
  expect((await s.read(gameSessionView, 'alice')).current?.status).toBe(
    'active'
  );
  await ui.get('game-session-board').expect.visible();
  await s.apply(reviewGameSessionMove, 'alice', 1);
  await ui.get('game-session-go-to-move').expect.visible();
  await ui.get('companion-analysis-open').expect.hidden();
  await ui.get('companion-analysis-suggest').expect.hidden();
}, 120_000);

test('analysis counts earlier occurrences and ends computer practice on repetition', async () => {
  await using s = await openConformanceHarness();
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  await s.apply(establishGameSession, 'chess', {
    history: [...cycle, ...cycle],
  });
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-opponent-start').tap();
  await ui.get('companion-analysis-recorded').tap();
  const path = ui.get('companion-analysis-path');
  await path.expect.text('Ng8');
  await ui.get('companion-analysis-ending').expect.visible();
  await ui.get('companion-opponent-start').expect.hidden();
  await ui.get('companion-opponent-stop').expect.hidden();
  await ui.get('companion-analysis-legal').expect.hidden();
  await ui.get('companion-analysis-suggest').expect.hidden();
  await s.advanceTime(2_000);
  await path.expect.text('Ng8');
  await ui.get('companion-analysis-undo').tap();
  await ui.get('companion-opponent-start').expect.visible();
  await ui.get('companion-analysis-step-1').tap();
  await path.expect.text('Ng8');
  await ui.get('companion-analysis-ending').expect.visible();
  await ui.get('companion-opponent-start').expect.hidden();
}, 120_000);
