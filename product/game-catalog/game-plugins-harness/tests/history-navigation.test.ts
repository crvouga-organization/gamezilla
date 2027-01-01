import { test } from 'bun:test';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { showGamePuzzleStats } from '@product/game-session-harness/puzzle-stats-records';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

test('chess history opens the list directly and Back retraces stats and replay', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const game = turnConformanceGameOf({ id: 'chess' }, 'game history');
  await s.apply(establishGameSession, game.shared.id, {
    history: game.fixtures.firstSideVictory,
  });
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const back = ui.get(Handles.navBack);
  const record = ui.get('game-history-record');
  await ui.get(Handles.gameChoice('stats')).expect.visible();
  await s.apply(showGamePuzzleStats, 'alice', game.shared.id);
  await back.tap();
  await record.expect.visible();
  await back.tap();
  await ui.get(Handles.gameChoice('history')).tap();
  await record.expect.visible();
  await record.expect.text('Replay', { exact: false });
  await ui.get(Handles.gameChoice('stats')).expect.visible();
  await record.tap();
  await ui.get('game-history-review-move').expect.visible();
  await ui.get(Handles.spaceTitle).expect.text('Game replay');
  await ui.get('game-history-review-play').expect.visible();
  await back.tap();
  await record.expect.visible();
  await back.tap();
  await ui.get(Handles.gameChoice('history')).expect.visible();
}, 120_000);
