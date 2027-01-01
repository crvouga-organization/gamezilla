import '@product/test-world-harness/preload';

import { test } from 'bun:test';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { openHarness } from './open-app-harness';

async function shown(
  ui: Awaited<ReturnType<typeof actorUi>>,
  ids: readonly string[]
) {
  const out: Record<string, boolean> = {};
  for (const id of ids) out[id] = await ui.get(id).isVisible();
  return out;
}

test('debug sokoban library room pack', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameMenu('sokoban')).tap();
  await ui.get(Handles.gameChoices).wait('visible', {
    timeoutMs: 20_000,
    visibleOr: ['content-play-packs', 'content-library'],
  });
  if (await ui.get(Handles.gameChoice('puzzle-library')).isVisible())
    await ui.get(Handles.gameChoice('puzzle-library')).tap();
  await ui.get('content-play-packs').wait('visible', { timeoutMs: 20_000 });
  console.log(
    'LIBRARY',
    await shown(ui, [
      'content-bundled-room-puzzles',
      'room-puzzles',
      'content-bundled-bundled:sokoban:sokoban-starter',
      'content-library',
      'content-more-packs',
      'status-connection-missing',
    ])
  );
  console.log(
    'LIBRARY TEXT',
    (await ui.get('content-library').text())?.slice(0, 900)
  );
}, 120_000);

test('debug bot resign result', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('space-quick-action-chess-vs-bot').tap();
  await ui.get('game-session-board').wait('visible', {
    timeoutMs: 20_000,
    visibleOr: ['game-session-start'],
  });
  if (await ui.get('game-session-start').isVisible())
    await ui.get('game-session-start').tap();
  await ui.get('game-session-board').expect.visible({ timeoutMs: 20_000 });
  console.log(
    'PLAY',
    await shown(ui, [
      'play-bots-resign-now',
      'game-session-resign-now',
      'game-session-commands',
      'game-session-resign',
    ])
  );
  if (await ui.get('play-bots-resign-now').isVisible())
    await ui.get('play-bots-resign-now').tap();
  else if (await ui.get('game-session-resign-now').isVisible())
    await ui.get('game-session-resign-now').tap();
  else {
    if (await ui.get('game-session-commands').isVisible())
      await ui.get('game-session-commands').tap();
    await ui.get('game-session-resign').tap();
  }
  await ui.get('game-session-resign-confirm').tap({ timeoutMs: 20_000 });
  await Bun.sleep(2000);
  console.log(
    'AFTER RESIGN',
    await shown(ui, [
      'game-session-resign-done',
      'game-result-close',
      'play-bots-outcome',
      'game-show-result',
      'game-session-rematch',
    ])
  );
}, 120_000);
