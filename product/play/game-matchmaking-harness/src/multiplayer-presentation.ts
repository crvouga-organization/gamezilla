import { multiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';

export async function shownMultiplayerLineup(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  return {
    opponent: await multiplayerText(s, actor, 'multiplayer-opponent'),
    timeControl: await multiplayerText(s, actor, 'multiplayer-time-control'),
    colour: await multiplayerText(s, actor, 'multiplayer-colour'),
  };
}

type ActorUi = Awaited<ReturnType<typeof actorUi>>;

const DETAILS_OPEN_WITHIN_MS = 5_000;

export async function openSearchDetails(ui: ActorUi): Promise<void> {
  const details = ui.get('multiplayer-search-details');
  const description = ui.get('multiplayer-search-description');
  if (!(await details.isVisible()) || (await description.isVisible())) return;
  await details.tap();
  await description.wait('visible', {
    timeoutMs: DETAILS_OPEN_WITHIN_MS,
    visibleOr: ['multiplayer-game'],
  });
}

export async function shownMultiplayerSearch(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  const elapsed = await multiplayerText(
    s,
    actor,
    'multiplayer-waiting-seconds'
  );
  const ui = await actorUi(s, actor);
  await openSearchDetails(ui);
  return {
    message: await multiplayerText(s, actor, 'multiplayer-search-description'),
    elapsedSeconds:
      elapsed !== null && /^\d+$/.test(elapsed) ? Number(elapsed) : null,
  };
}
export async function opponentSearchPresentation(
  s: ProductHarness,
  actor: string
) {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const text = async (id: string) =>
    (await ui.get(id).isVisible()) ? ui.get(id).text() : null;
  const attribute = async (id: string, name: string) =>
    (await ui.get(id).isVisible()) ? ui.get(id).attribute(name) : null;
  const clockChoiceShown = await ui.get('multiplayer-clock-select').isVisible();
  return {
    clockChoiceShown,
    whiteClock: await text('multiplayer-white-clock'),
    blackClock: await text('multiplayer-black-clock'),
    clockDetail: await text('multiplayer-time-control'),
    firstMoveCountdown: await text('multiplayer-first-move-countdown'),
    waitingSeconds: await text('multiplayer-waiting-seconds'),
    opponent: await text('multiplayer-opponent'),
    side: await text('multiplayer-colour'),
    stopOffered:
      (await ui.get('multiplayer-waiting').isVisible()) &&
      (await ui.get(Handles.navBack).isVisible()) &&
      (await ui.get(Handles.navBack).attribute('disabled')) === null &&
      (await ui.get(Handles.navBack).attribute('aria-disabled')) !== 'true',
    seeking: await ui.get('multiplayer-waiting').isVisible(),
    gameId: (await ui.get('multiplayer-game').isVisible())
      ? await ui.get('multiplayer-game').attribute('data-game-id')
      : null,
    nearSide: await attribute('multiplayer-seat-near', 'data-side'),
    farSide: await attribute('multiplayer-seat-far', 'data-side'),
    nearPlayer: await attribute('multiplayer-seat-near', 'data-profile-id'),
    farPlayer: await attribute('multiplayer-seat-far', 'data-profile-id'),
    error: await text('multiplayer-error'),
  };
}
