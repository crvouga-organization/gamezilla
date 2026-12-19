import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

const board = 'companion-analysis-board';

async function analyzeAfterOpening(s: OpenHarness, id: string) {
  const game = turnConformanceGameOf({ id }, 'rehearsing a variation');
  const history = game.fixtures.firstSideVictory;
  await s.apply(establishGameSession, id, { history });
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  const position = () => s.read(gameHistoryReviewPosition, 'alice');
  const final = present(await position(), 'finished replay');
  await ui.get('game-history-review-first').tap();
  await ui.get('game-history-review-forward').tap();
  const root = present(await position(), 'replay after the opening move');
  await ui.get('companion-analysis-open').tap();
  const play = (action: string) =>
    game.shared.automation.turns.perform(ui, board, action);
  const seats = gameSides(game.shared.turnGame.rules).length;
  const length = id === 'chess' ? seats : 2 * seats;
  const labels = game.fixtures.firstSideVictoryLabels.slice(1, length + 1);
  for (const _label of labels)
    await ui.get('companion-analysis-recorded').tap();
  const first = present(history[1], 'first decision');
  const recorded = present(history[1 + seats], 'second decision');
  const second = id === 'chess' ? 'g8f6' : recorded;
  if (id === 'chess') {
    await play(second);
    labels.push('Nf6');
  }
  const line = labels.join(' · ');
  await ui.get('companion-analysis-path').expect.text(line);
  return {
    ui,
    play,
    line,
    first,
    second,
    recorded,
    position,
    root,
    final,
    labels,
    seats,
  };
}

type Analysis = Awaited<ReturnType<typeof analyzeAfterOpening>>;

async function rehearse({
  ui,
  play,
  first,
  second,
  labels,
  seats,
  line,
}: Analysis) {
  await ui.get('companion-rehearse-start').tap();
  await ui.get(board).expect.visible();
  await ui.get('companion-analysis-recorded').expect.hidden();
  await ui.get('companion-analysis-path').expect.hidden();
  await ui.get('companion-rehearse-play').expect.hidden();
  const complete = ui.get('companion-rehearse-complete');
  const prompt = ui.get('companion-rehearse-prompt');
  await prompt.expect.text('Move 1 of ' + labels.length, { exact: false });
  await play(first);
  await complete.expect.hidden();
  await prompt.expect.text('Move ' + (seats + 1) + ' of ' + labels.length, {
    exact: false,
  });
  await play(second);
  await complete.expect.text(line);
  await prompt.expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-reveal').expect.hidden();
}

async function repeatWithHelp({
  ui,
  play,
  first,
  second,
  recorded,
  seats,
  labels,
  line,
}: Analysis) {
  await ui.get('companion-rehearse-again').tap();
  const complete = ui.get('companion-rehearse-complete');
  const prompt = ui.get('companion-rehearse-prompt');
  await complete.expect.hidden();
  await play(first);
  if (recorded !== second) {
    await play(recorded);
    await complete.expect.hidden();
    await prompt.expect.text('That move differs from your line.', {
      exact: false,
    });
  }
  await ui.get('companion-rehearse-reveal').tap();
  await complete.expect.hidden();
  await ui.get('companion-rehearse-play').expect.text('Play ' + labels[seats]);
  await ui.get('companion-rehearse-play').tap();
  await complete.expect.text(line);
  await prompt.expect.text('Line complete with help.', { exact: false });
  await ui.get('companion-rehearse-exit').tap();
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' rehearses two decisions from the second seat and leaves the line and replay intact', async () => {
    await using s = await openConformanceHarness();
    const analysis = await analyzeAfterOpening(s, id);
    await rehearse(analysis);
    await repeatWithHelp(analysis);
    const { ui, position, line, root, final } = analysis;
    await ui.get('companion-analysis-path').expect.text(line);
    await ui.get('companion-analysis-close').tap();
    expect(await position()).toBe(root);
    await ui.get('game-history-review-last').tap();
    expect(await position()).toBe(final);
  }, 120_000);
}
