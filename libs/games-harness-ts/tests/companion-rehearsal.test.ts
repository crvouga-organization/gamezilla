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

async function openAfterOpening(s: OpenHarness, id: string) {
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
  return { game, history, ui, play, seats, position, root, final };
}

type Replay = Awaited<ReturnType<typeof openAfterOpening>>;

async function checkReplay({ ui, position, root, final }: Replay) {
  await ui.get('companion-analysis-close').tap();
  expect(await position()).toBe(root);
  await ui.get('game-history-review-last').tap();
  expect(await position()).toBe(final);
}

async function analyzeAfterOpening(s: OpenHarness, id: string) {
  const replay = await openAfterOpening(s, id);
  const { game, history, ui, play, seats } = replay;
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
  return { ...replay, line, first, second, recorded, labels };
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

async function checkBoard({ game, ui, history, seats }: Replay, ply: number) {
  await ui.get(board).expect.visible();
  if (game.shared.id === 'chess') {
    expect(await ui.get(board).attribute('aria-label')).toContain(
      'white facing you'
    );
    const probe = present(await ui.get(board + '-probe').text(), 'chess board');
    const drawn: unknown = JSON.parse(probe);
    expect(drawn).toMatchObject({
      fen: game.shared.turnGame.rules.replay(history, ply),
    });
  } else if (game.shared.id === 'connect-four') {
    const description = present(await ui.get(board).text(), 'disc layout');
    const discs = description.match(
      /Column \d+, row \d+: (Red circle|Yellow diamond)/g
    );
    expect(discs).toHaveLength(ply);
    for (let row = 1; row <= ply / 2; row++) {
      expect(discs).toContain(`Column 1, row ${row}: Red circle`);
      expect(discs).toContain(`Column 2, row ${row}: Yellow diamond`);
    }
  } else {
    const pawns =
      seats === 4
        ? [
            'South red circle',
            'West gold diamond',
            'North green triangle',
            'East black square',
          ]
        : ['South red circle', 'North gold diamond'];
    const squares = seats === 4 ? ['e1', 'a5', 'e9', 'i5'] : ['e1', 'e9'];
    for (const [index, square] of history.slice(0, ply).entries())
      squares[index % seats] = square;
    for (const [i, pawn] of pawns.entries()) {
      const square = present(squares[i], pawn);
      expect(
        await ui.get(board + '-action-' + square).attribute('aria-label')
      ).toContain(pawn);
    }
  }
}

async function rehearseLaterSide(replay: Replay, player: string) {
  const { ui, game, history, seats, play } = replay;
  const first = seats === 4 ? 3 : 2;
  const second = first + seats;
  const labels = game.fixtures.firstSideVictoryLabels.slice(1, second + 2);
  const start = ui.get(
    'companion-rehearse-start-' + (seats === 4 ? 'blue' : 'white')
  );
  for (const [index] of labels.entries()) {
    if (index < first) await start.expect.hidden();
    await ui.get('companion-analysis-recorded').tap();
  }
  await ui.get('companion-analysis-step-1').tap();
  if (game.shared.id === 'chess') await ui.get('companion-analysis-flip').tap();
  await start.expect.text('Rehearse line as ' + player);
  await start.tap();
  const prompt = ui.get('companion-rehearse-prompt');
  const again = ui.get('companion-rehearse-again');
  const checkDecision = async (ply: number) => {
    await prompt.expect.text(
      `Play as ${player}. Move ${ply} of ${labels.length}. Replies play automatically.`
    );
    await checkBoard(replay, ply);
  };
  await checkDecision(first);
  await again.expect.hidden();
  await ui.get('companion-rehearse-reveal').tap();
  await ui
    .get('companion-rehearse-play')
    .expect.text('Play ' + labels[first - 1]);
  await ui.get('companion-rehearse-play').tap();
  await checkDecision(second);
  await again.tap();
  await checkDecision(first);
  await again.expect.hidden();
  await play(present(history[first], 'first decision'));
  await checkDecision(second);
  await play(present(history[second], 'second decision'));
  await prompt.expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-complete').expect.text(labels.join(' · '));
  await checkBoard(replay, labels.length + 1);
  await ui.get('companion-rehearse-exit').tap();
  const path = ui.get('companion-analysis-path');
  await path.expect.text(present(labels[0], 'first move'));
  if (game.shared.id === 'chess')
    expect(await ui.get(board).attribute('aria-label')).toContain(
      'black facing you'
    );
  await ui.get('companion-analysis-end').tap();
  await path.expect.text(labels.join(' · '));
}

for (const [id, side] of [
  ['chess', 'White'],
  ['connect-four', 'Red circle'],
  ['quoridor', 'South red circle'],
  ['quoridor-hill', 'East black square'],
] as const) {
  test(id +
    ' plays the introduction and replies automatically when rehearsing as ' +
    side, async () => {
    await using s = await openConformanceHarness();
    const replay = await openAfterOpening(s, id);
    await rehearseLaterSide(replay, side);
    await checkReplay(replay);
  }, 120_000);

  test(id +
    ' rehearses two decisions from the second seat and leaves the line and replay intact', async () => {
    await using s = await openConformanceHarness();
    const analysis = await analyzeAfterOpening(s, id);
    await rehearse(analysis);
    await repeatWithHelp(analysis);
    await analysis.ui.get('companion-analysis-path').expect.text(analysis.line);
    await checkReplay(analysis);
  }, 120_000);
}
