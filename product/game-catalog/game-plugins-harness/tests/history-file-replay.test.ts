import { expect, test } from 'bun:test';
import { historyFile } from '@product/game-session-client/history-files';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { pickGame } from '@product/game-session-harness/game-navigation';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { finishingSimulationExample } from '@product/game-session-harness/simulation-fixtures';
import {
  LIGHT_CYCLES_QUAD_HARNESS_GAME,
  LIGHT_CYCLES_TRIO_HARNESS_GAME,
} from '@product/light-cycles-harness/light-cycles-harness-game';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { openConformanceHarness } from './conformance-world';

test('a guest can fix a bad paste, replay PGN and download again without a saved game', async () => {
  await using s = await openConformanceHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('history-menu').tap();
  await ui.get('history-download').expect.hidden();
  await ui.get('history-open').tap();
  const paste = ui.get('history-pgn');
  await paste.input('1. e4 e5 2. Ke9');
  const replay = ui.get('history-file-replay');
  await replay.expect.text('Replay game');
  await replay.tap();
  await ui.get('history-file-error').expect.visible();
  await paste.clear();
  await paste.input('1. f3 e5 2. g4 Qh4# 0-1');
  await replay.tap();
  await ui.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toContain(
    'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR'
  );
  await ui.get('game-session-commands').tap();
  expect(await ui.get('replay-download').attribute('download')).toBe(
    'chess-game.pgn'
  );
}, 60000);

test.each([LIGHT_CYCLES_TRIO_HARNESS_GAME, LIGHT_CYCLES_QUAD_HARNESS_GAME])(
  '$label opens a game file as a result with the original final board',
  async (game) => {
    await using s = await openConformanceHarness();
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', 'light-cycles');
    await s.apply(openGameHistory, 'alice');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('history-mode-' + game.shared.id).tap();
    const empty = ui.get('game-history-empty');
    await empty.expect.visible();
    expect(await empty.text()).not.toContain('replay');
    await ui.get('history-menu').tap();
    await ui.get('history-open').tap();
    const position = finishingSimulationExample(game).expectedPosition;
    const file = historyFile(game.client.presentation, [
      { position, moves: [], result: 'won', winners: ['white'], endedAt: null },
    ]);
    await ui.get('puzzle-load-file').selectFile({
      name: 'result.jsonl',
      bytes: [...new TextEncoder().encode(file)],
    });
    const open = ui.get('history-file-replay');
    await open.wait('enabled');
    await open.expect.text('View result');
    await open.tap();
    await ui.get(Handles.spaceTitle).expect.text('Game result');
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
    await ui.get('game-history-board-review').expect.visible();
    await ui.get('game-history-review-play').expect.hidden();
  },
  60000
);

type World = Awaited<ReturnType<typeof openConformanceHarness>>;

async function replayPasted(s: World, pgn: string) {
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('history-menu').tap();
  await ui.get('history-open').tap();
  await ui.get('history-pgn').input(pgn);
  await ui.get('history-file-replay').tap();
  await ui.get('game-history-review-move').expect.visible();
  return ui;
}

const CASTLED_AT_ONCE =
  '[Variant "Chess960"]\n[FEN "bqnnrkrb/pppppppp/8/8/8/8/PPPPPPPP/BQNNRKRB w GEge - 0 1"]\n\n1. O-O e5 1-0';

test('a guest can replay a pasted Chess960 game through its castle and download it again', async () => {
  await using s = await openConformanceHarness();
  const ui = await replayPasted(s, CASTLED_AT_ONCE);
  const position = await s.read(gameHistoryReviewPosition, 'alice');
  expect(position).toStartWith(
    'bqnnrkrb/pppp1ppp/8/4p3/8/8/PPPPPPPP/BQNNRRKB w '
  );
  await ui.get('game-session-commands').tap();
  const link = ui.get('replay-download');
  expect(await link.attribute('download')).toBe('chess-game.pgn');
}, 60000);

test('the opening explorer, made from standard games, is offered only for a standard game', async () => {
  const explorerFor = async (pgn: string) => {
    await using s = await openConformanceHarness();
    const ui = await replayPasted(s, pgn);
    await ui.get('companion-analysis-open').tap();
    await ui.get('companion-analysis-board').expect.visible();
    await s.read((world) => world.session.waitForIdle());
    return (await ui.snapshotHtml())?.includes('Opening explorer');
  };
  expect(await explorerFor('1. e4 e5 1-0')).toBe(true);
  expect(await explorerFor(CASTLED_AT_ONCE)).toBe(false);
}, 120000);
