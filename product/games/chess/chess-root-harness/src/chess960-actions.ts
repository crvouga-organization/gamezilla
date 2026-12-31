import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';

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
    const ui = await actorUi(s, actor);
    await ui.get('play-bots-settings').tap();
    await tapRules(s, actor, 'chess960');
    await ui.get('game-session-start').tap();
  },
});

/** The rules named beside a game in play, or null when it is standard chess. */
export async function chessRulesNamed(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const named = (await actorUi(s, actor)).get('game-session-variant');
  await bringToFront(s, actor);
  return (await named.isVisible()) ? await named.text() : null;
}

/** What the history's newest game says about itself. */
export async function historyRecordText(
  s: ProductHarness,
  actor: string
): Promise<string> {
  const record = (await actorUi(s, actor)).get('game-history-record');
  return (await record.text()) ?? '';
}
