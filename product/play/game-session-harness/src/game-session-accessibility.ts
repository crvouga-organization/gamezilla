import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { isHiddenFromAt } from '@platform/a11y-shared/visibility';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { actorPage, tabTo } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { readGameSessionProbe } from './game-session-probe';
import { waitGameSessionSettled } from './game-session-ui';

export type GameSessionSideChoice = 'take' | 'open' | 'close';

export const chooseGameSessionSideWithKeyboard = scenarioAction({
  name: 'chooseGameSessionSideWithKeyboard',
  act: async (
    s,
    actor: string,
    side: GameSessionSide,
    choice: GameSessionSideChoice
  ) => {
    const probe = await readGameSessionProbe(s, actor);
    if (probe === null) throw new Error(`${actor} sees no game session`);
    const ui = await actorUi(s, actor);
    const holder = `game-session-${side}-holder`;
    if (!(await ui.get(holder).isVisible())) {
      await tabTo(s, actor, `game-session-${side}-choices`);
      await ui.key('enter');
      await s.session.waitForIdle();
    }
    await tabTo(s, actor, holder);
    await ui.key('enter');
    await s.session.waitForIdle();
    await ui.key(choice === 'take' ? 'home' : 'end');
    if (
      choice === 'take' &&
      (await ui.get(holder).attribute('data-value')) === 'current'
    )
      await ui.key('arrowDown');
    if (choice === 'open') await ui.key('arrowUp');
    await ui.key('enter');
    await waitGameSessionSettled(s, actor, probe.settled);
  },
});

export const startGameSessionWithKeyboard = scenarioAction({
  name: 'startGameSessionWithKeyboard',
  act: async (s, actor: string) => {
    const probe = await readGameSessionProbe(s, actor);
    if (probe === null) throw new Error(`${actor} sees no game session`);
    await tabTo(s, actor, 'game-session-start');
    await (await actorUi(s, actor)).key('enter');
    await waitGameSessionSettled(s, actor, probe.settled);
  },
});

export const listenToGameSession = scenarioAction({
  name: 'listenToGameSession',
  act: async (s, actor: string) => {
    await actorPage(s, actor);
  },
});

export async function readGameSessionHeard(s: ProductHarness, actor: string) {
  const page = await actorPage(s, actor);
  const status = page.querySelector('[data-testid="game-session-status"]');
  if (
    status === null ||
    isHiddenFromAt(status) ||
    status.getAttribute('role') !== 'status' ||
    status.getAttribute('aria-live') !== 'polite'
  )
    throw new Error('the game session status is not announced');
  return {
    description: status.textContent ?? '',
    problems: auditTree(page).map(formatFailure),
  };
}
