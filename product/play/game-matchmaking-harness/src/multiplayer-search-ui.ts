import {
  timeControlKey,
  timeControlOf,
} from '@product/game-matchmaking-shared/time-control';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type {
  HarnessActor,
  ProductHarness,
} from '@product/test-world-harness/harness';
import {
  openMultiplayerPlace,
  tapMultiplayerControl,
} from './multiplayer-places';
import { holdOpponentPool } from './opponent-pool-hold';

export function clockChoiceOf(timeControl: string): string {
  return timeControl.split('/').at(-1) ?? timeControl;
}

export async function openClockPicker(
  ui: HarnessActor['ui'],
  timeControl: string,
  keyboard = false
) {
  const press = (id: string) =>
    keyboard ? ui.get(id).key('enter') : ui.get(id).tap();
  await press('multiplayer-clock-select');
  if (
    clockChoiceOf(timeControl) === '5+3' &&
    !(await ui.get('multiplayer-time-control-5-3').isVisible())
  )
    await press('multiplayer-more-clocks');
}

const searches = new WeakMap<ProductHarness, Set<string>>();
export function scenarioSearchActors(s: ProductHarness): readonly string[] {
  return [...(searches.get(s) ?? [])];
}

export const requestGameOpponent = scenarioAction({
  name: 'requestGameOpponent',
  act: async (s, actor: string, timeControl: string) => {
    await holdOpponentPool(s);
    const ui = await actorUi(s, actor);
    await pollUntil(
      s,
      async () =>
        (await openMultiplayerPlace(s, actor, 'home')) === 'unreachable'
          ? null
          : true,
      { maxMs: 15000, description: 'the choices of a new opponent search' }
    );
    if (timeControlOf(timeControl) !== null) {
      await openClockPicker(ui, timeControl);
      await tapMultiplayerControl(
        s,
        actor,
        `multiplayer-time-control-${timeControlKey(clockChoiceOf(timeControl))}`
      );
    }
    await ui.get('multiplayer-find').wait('enabled');
    const actors = searches.get(s) ?? new Set<string>();
    actors.add(actor);
    searches.set(s, actors);
    await ui.get('multiplayer-find').tap();
    await pollUntil(
      s,
      async () => {
        return (await ui.get('multiplayer-waiting').isVisible()) ||
          (await ui.get('multiplayer-game').isVisible())
          ? true
          : null;
      },
      { maxMs: 15000, description: 'opponent search accepted or assigned' }
    );
    if (typeof s.session.waitForIdle === 'function')
      await s.session.waitForIdle();
  },
});
