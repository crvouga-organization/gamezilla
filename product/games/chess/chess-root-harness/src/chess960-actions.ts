import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { CHESS_GAME_ID } from './chess-playable';

const RULES = 'game-session-option-rules';

async function tapRules(s: ProductHarness, actor: string, rules: string) {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  if (!(await ui.get(`${RULES}-${rules}`).isVisible()))
    await ui.get(RULES).tap();
  await ui.get(`${RULES}-${rules}`).tap();
  await s.session.waitForIdle();
}

export const chooseChessRules = scenarioAction({
  name: 'chooseChessRules',
  act: tapRules,
});

export const startChess960AgainstBot = scenarioAction({
  name: 'startChess960AgainstBot',
  act: async (s, actor: string) => {
    await pickGame.act(s, actor, CHESS_GAME_ID);
    await openGameChoice.act(s, actor, 'vs-bot');
    const ui = await actorUi(s, actor);
    await ui.get('play-bots-settings').tap();
    await tapRules(s, actor, 'chess960');
    await ui.get('game-session-start').tap();
  },
});

export async function chessRulesNamed(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const named = (await actorUi(s, actor)).get('game-session-variant');
  await bringToFront(s, actor);
  return (await named.isVisible()) ? await named.text() : null;
}

export async function replayedPosition(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const shown = (await actorUi(s, actor)).get('game-history-review-move');
  return shown.attribute('data-shown-position');
}

export const replayFromStart = scenarioAction({
  name: 'replayFromStart',
  act: async (s, actor: string) =>
    (await actorUi(s, actor)).get('game-history-review-first').tap(),
});

export const returnToHistory = scenarioAction({
  name: 'returnToHistory',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(Handles.navBack).tap();
    await ui.get('game-history-record').expect.visible();
  },
});

export async function historyRecordText(
  s: ProductHarness,
  actor: string
): Promise<string> {
  const record = (await actorUi(s, actor)).get('game-history-record');
  return (await record.text()) ?? '';
}
