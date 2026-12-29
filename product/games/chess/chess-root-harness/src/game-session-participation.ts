import { showGameSessions } from '@product/game-session-harness/game-navigation';
import {
  inActiveGameSession,
  readGameSessionScreen,
} from '@product/game-session-harness/game-session-screen';
import { configureGameSession } from '@product/game-session-harness/game-session-ui';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { CHESS_GAME_ID } from './chess-playable';

async function hostGameSessionSpace(
  s: ProductHarness,
  host: string
): Promise<string> {
  if (!s.actors.has(host)) {
    await Promise.resolve(signInWithGoogle.act(s, host));
    await Promise.resolve(startSpace.act(s, host));
  }
  const link = await readSpaceLink(s, host);
  if (link === null) throw new Error(`${host} is not in the space they host`);
  await showGameSessions(s, host, CHESS_GAME_ID);
  return link;
}

async function startWithActorAsWhite(
  s: ProductHarness,
  host: string,
  actor: string
): Promise<void> {
  const status = (await readGameSessionScreen(s, host))?.current?.status;
  if (status === undefined || status === 'completed' || status === 'cancelled')
    await configureGameSession(s, host, {
      operation: 'create',
      mode: 'vs-human',
    });
  await configureGameSession(s, host, { operation: 'open', side: 'white' });
  await configureGameSession(s, host, { operation: 'take', side: 'black' });
  await configureGameSession(s, actor, { operation: 'claim', side: 'white' });
  await configureGameSession(s, actor, { operation: 'ready' });
  await configureGameSession(s, host, { operation: 'ready' });
  await configureGameSession(s, host, { operation: 'start' });
}

export const setGameSessionParticipation = scenarioAction({
  name: 'setGameSessionParticipation',
  act: async (s, actor: string, host: string, active: boolean) => {
    const link = await hostGameSessionSpace(s, host);
    if ((await shownSpaceLink(s, actor)) !== link)
      await Promise.resolve(joinViaLink.act(s, actor, link));
    await showGameSessions(s, actor, CHESS_GAME_ID);
    if ((await inActiveGameSession(s, actor)) === active) return;
    if (active) await startWithActorAsWhite(s, host, actor);
    else await configureGameSession(s, host, { operation: 'cancel' });
  },
});
