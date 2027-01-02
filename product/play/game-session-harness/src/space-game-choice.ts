import {
  VS_BOT_SCREEN,
  VS_HUMAN_SCREEN,
} from '@product/game-session-shared/game-session-state';
import { dismissGameResult } from '@product/spaces-harness/space-bar-gestures';
import { SPACE_WAIT_MS, waitForOneOf } from '@product/spaces-harness/space-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { setUpSpaceGame } from '@product/test-world-harness/game-tiles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  visible,
} from '@product/test-world-harness/observations';
import { closeGameSessionSheets } from './game-session-places';

const SPACE_MODES = Handles.spaceModes;
const GAME_SESSION = 'game-session-content';

export type SpaceView = 'choice' | 'game' | 'host offline' | 'elsewhere';

export async function readSpaceView(
  s: ProductHarness,
  actor: string,
  _gameId?: string
): Promise<SpaceView> {
  await bringToFront(s, actor);
  if (await visible(s, actor, [SPACE_MODES])) return 'choice';
  if (await visible(s, actor, [GAME_SESSION, Handles.spaceGameSelect]))
    return 'game';
  if (await visible(s, actor, [Handles.spaceHostOffline]))
    return 'host offline';
  return 'elsewhere';
}

export function hostChoosesGameShown(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  return visible(s, actor, [Handles.spaceHostChoosesGame]);
}

export function pickGameOffered(
  s: ProductHarness,
  actor: string,
  _gameId?: string
): Promise<boolean> {
  return visible(s, actor, [SPACE_MODES]);
}

export function goBackToGameChoiceOffered(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  return visible(s, actor, [Handles.navBack]);
}

function spaceShown(s: ProductHarness, actor: string): Promise<string> {
  return waitForOneOf(
    s,
    actor,
    [SPACE_MODES, GAME_SESSION, Handles.spaceGameSelect],
    'the space view'
  );
}

const DEEPEST_SCREEN = 4;

async function backToModes(
  s: ProductHarness,
  actor: string,
  confirmLeave = false
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  for (let step = 0; step < DEEPEST_SCREEN; step += 1) {
    if (await ui.get(SPACE_MODES).isVisible()) return true;
    if (await ui.get('game-back-stay').isVisible()) {
      if (confirmLeave && (await ui.get('game-back-confirm').isVisible())) {
        await ui.get('game-back-confirm').tap();
        await s.session.waitForIdle();
        continue;
      }
      await ui.get('game-back-stay').tap();
      return false;
    }
    if (await ui.get(GAME_SESSION).isVisible())
      await closeGameSessionSheets(s, actor);
    if (!(await ui.get(Handles.navBack).isVisible())) return false;
    await dismissGameResult(ui, SPACE_WAIT_MS);
    await ui.get(Handles.navBack).tap();
    await s.session.waitForIdle();
  }
  return ui.get(SPACE_MODES).isVisible();
}

export const attemptPickGame = scenarioAction({
  name: 'attemptPickGame',
  act: async (
    s,
    actor: string,
    gameId: string,
    modeId: string = VS_HUMAN_SCREEN
  ) => {
    await bringToFront(s, actor);
    if ((await spaceShown(s, actor)) !== SPACE_MODES) return;
    const ui = await actorUi(s, actor);
    const tile = ui.get(Handles.spaceMode(modeId));
    if (await tile.isVisible()) {
      await tile.tap({ timeoutMs: SPACE_WAIT_MS });
      const shown = await waitForOneOf(
        s,
        actor,
        [
          GAME_SESSION,
          Handles.spaceGameSelect,
          Handles.spaceHostChoosesGame,
          Handles.statusConnectionMissing,
          SPACE_MODES,
        ],
        'the mode, or why not'
      );
      if (shown === GAME_SESSION || shown === Handles.spaceGameSelect) {
        await setUpSpaceGame(s, ui, gameId);
      }
    }
  },
});

export const attemptGoBackToGameChoice = scenarioAction({
  name: 'attemptGoBackToGameChoice',
  act: async (s, actor: string, _gameId?: string) => {
    await bringToFront(s, actor);
    const shown = await waitForOneOf(
      s,
      actor,
      [SPACE_MODES, GAME_SESSION, Handles.spaceGameSelect, Handles.navBack],
      'the space view'
    );
    if (shown === SPACE_MODES) return;
    await backToModes(s, actor, false);
  },
});

const MODE_SCREENS = [
  VS_BOT_SCREEN,
  VS_HUMAN_SCREEN,
  'puzzle',
  'multiplayer',
  'puzzle-library',
  'history',
  'settings',
] as const;

export function hostLeadsShown(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  return visible(s, actor, [Handles.spaceHostLeads]);
}

const attemptOpenGameChoice = scenarioAction({
  name: 'attemptOpenGameChoice',
  act: async (s, actor: string) => {
    await bringToFront(s, actor);
    const ui = await actorUi(s, actor);
    await ui.get(SPACE_MODES).wait('visible', { timeoutMs: SPACE_WAIT_MS });
    for (const screen of MODE_SCREENS) {
      const choice = ui.get(Handles.spaceMode(screen));
      if (!(await choice.isVisible())) continue;
      await choice.tap();
      await s.session.waitForIdle();
      return;
    }
    throw new Error(`${actor} is offered none of the space modes`);
  },
});

export const leaveToGameChoice = scenarioAction({
  name: 'leaveToGameChoice',
  act: async (s, actor: string, _gameId?: string) => {
    await bringToFront(s, actor);
    const shown = await waitForOneOf(
      s,
      actor,
      [SPACE_MODES, GAME_SESSION, Handles.spaceGameSelect, Handles.navBack],
      'the space view'
    );
    if (shown === SPACE_MODES) return;
    await backToModes(s, actor, true);
  },
});

export const SPACE_GAME_CHOICE_ACTIONS = [
  attemptPickGame,
  attemptGoBackToGameChoice,
  leaveToGameChoice,
  attemptOpenGameChoice,
];
