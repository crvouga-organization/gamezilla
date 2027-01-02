import { MULTIPLAYER_SCREEN } from '@product/game-matchmaking-harness/multiplayer-places';
import { tapSpaceBarControl } from '@product/spaces-harness/space-bar-gestures';
import { SPACE_WAIT_MS } from '@product/spaces-harness/space-ui';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import {
  chooseSpaceGameAndMode,
  setUpSpaceGame,
} from '@product/test-world-harness/game-tiles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  visible,
} from '@product/test-world-harness/observations';
import { gameSessionScreen } from './game-session-places';

export const SHARED_SCREEN_MARK = {
  'vs-human': 'game-session-content',
  'vs-bot': 'game-session-content',
  multiplayer: MULTIPLAYER_SCREEN,
  history: 'game-history-statistics',
} as const;

type SharedGameScreen = keyof typeof SHARED_SCREEN_MARK;

export const SHARED_GAME_CHOICES: readonly SharedGameScreen[] = [
  'vs-human',
  'vs-bot',
  'multiplayer',
  'history',
];

const MODE_ALIASES: Readonly<Record<string, string>> = {
  'how-to-play': 'classroom',
  'puzzle-history': 'history',
};

function canonicalModeId(screen: string): string {
  return MODE_ALIASES[screen] ?? screen;
}

export const openSpaceMode = scenarioAction({
  name: 'openSpaceMode',
  act: async (s, actor: string, screen: string, gameId?: string) => {
    const ui = await actorUi(s, actor);
    await bringToFront(s, actor);
    const modeId = canonicalModeId(screen);
    const tile = ui.get(Handles.spaceMode(modeId));
    if (await tile.isVisible()) {
      await tile.tap();
    } else {
      const legacy = ui.get(Handles.gameChoice(screen));
      if (await legacy.isVisible()) await legacy.tap();
      else {
        await tile.expect.visible();
        await tile.tap();
      }
    }
    if (gameId !== undefined) {
      await ui.get(Handles.spaceModes).expect.hidden();
      await setUpSpaceGame(s, ui, gameId);
    }
  },
});

const selectModeGame = scenarioAction({
  name: 'selectModeGame',
  act: async (s, actor: string, gameId: string) => {
    const ui = await actorUi(s, actor);
    await bringToFront(s, actor);
    await setUpSpaceGame(s, ui, gameId);
  },
});

export const openGameChoice = scenarioAction({
  name: 'openGameChoice',
  act: async (s, actor: string, screen: string) => {
    await Promise.resolve(openSpaceMode.act(s, actor, screen));
  },
});

async function backInGame(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  await tapSpaceBarControl(ui, Handles.navBack, SPACE_WAIT_MS);
}

export const goBackInGame = scenarioAction({
  name: 'goBackInGame',
  act: backInGame,
});

const PUZZLE_MODES = [
  'puzzle-daily',
  'puzzle-sprint',
  'puzzle-survival',
] as const;

const PUZZLE_GAME_CHOICES = [
  'puzzle',
  'puzzle-library',
  ...PUZZLE_MODES,
  'puzzle-build',
  'classroom',
  'study',
  'tournaments',
  'settings',
] as const;

export type GameChoiceScreen =
  | SharedGameScreen
  | (typeof PUZZLE_GAME_CHOICES)[number];

export async function offeredGameChoices(
  s: ProductHarness,
  actor: string
): Promise<readonly GameChoiceScreen[]> {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  const offered: GameChoiceScreen[] = [];
  for (const screen of [...SHARED_GAME_CHOICES, ...PUZZLE_GAME_CHOICES])
    if (await ui.get(Handles.spaceMode(screen)).isVisible())
      offered.push(screen);
  return offered;
}

export async function showsGameScreen(
  s: ProductHarness,
  actor: string,
  screen: SharedGameScreen | null
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  return ui
    .get(screen === null ? Handles.spaceModes : SHARED_SCREEN_MARK[screen])
    .isVisible();
}

type Node = ReturnType<Awaited<ReturnType<typeof actorUi>>['get']>;

async function pressWhileShown(
  node: Node,
  press: () => Promise<void>
): Promise<boolean> {
  try {
    await press();
  } catch (error) {
    if (await node.isVisible()) throw error;
  }
  return true;
}

async function tapUnlessBusy(node: Node): Promise<boolean> {
  if ((await node.attribute('aria-busy')) === 'true') return false;
  return pressWhileShown(node, () => node.tap());
}

const SCREEN_CHANGE_MS = 2_000;
const UNKNOWN_SCREEN = 'elsewhere';

type PressOncePerScreen = (
  screen: string,
  remainingMs: () => number,
  press: () => Promise<boolean>
) => Promise<void>;

function oncePerScreen(): PressOncePerScreen {
  let last: { readonly screen: string; readonly remainingMs: number } | null =
    null;
  return async (screen, remainingMs, press) => {
    const stillChanging =
      last !== null &&
      [last.screen, UNKNOWN_SCREEN].includes(screen) &&
      last.remainingMs - remainingMs() < SCREEN_CHANGE_MS;
    if (stillChanging) return;
    if (await press()) last = { screen, remainingMs: remainingMs() };
  };
}

export async function showGameSessions(
  s: ProductHarness,
  actor: string,
  gameId: string,
  mode: 'vs-human' | 'vs-bot' = 'vs-human'
): Promise<void> {
  const ui = await actorUi(s, actor);
  const content = ui.get(SHARED_SCREEN_MARK[mode]);
  const pressOnce = oncePerScreen();
  await pollUntil(
    s,
    async (remainingMs) => {
      await bringToFront(s, actor);
      const onModes = await ui.get(Handles.spaceModes).isVisible();
      if (onModes || !(await content.isVisible())) {
        const tile = ui.get(Handles.spaceMode(mode));
        if (await tile.isVisible())
          await pressOnce('modes', remainingMs, () => tapUnlessBusy(tile));
        if (onModes || !(await content.isVisible())) return null;
      }
      return (await chooseSpaceGameAndMode(s, ui, gameId)) ? null : true;
    },
    {
      maxMs: 15_000,
      stepMs: 1,
      actor,
      description: `${actor} reaches game sessions`,
    }
  );
}

export const openGameSessions = scenarioAction({
  name: 'openGameSessions',
  act: showGameSessions,
});

async function screenInSpace(
  s: ProductHarness,
  actor: string
): Promise<string> {
  if (await visible(s, actor, [Handles.spaceModes])) return 'modes';
  return (await gameSessionScreen(s, actor)) ?? UNKNOWN_SCREEN;
}

export async function confirmClosingSetup(
  ui: Awaited<ReturnType<typeof actorUi>>
): Promise<boolean> {
  const close = ui.get('game-back-confirm');
  if (!(await close.isVisible())) return false;
  if ((await close.text()) !== 'Close game') return false;
  await close.tap();
  return true;
}

export async function closeSetup(
  s: ProductHarness,
  actor: string
): Promise<void> {
  await backInGame(s, actor);
  await confirmClosingSetup(await actorUi(s, actor));
}

export const switchSpaceGame = scenarioAction({
  name: 'switchSpaceGame',
  act: async (s, host: string, gameId: string) => {
    const ui = await actorUi(s, host);
    const pressOnce = oncePerScreen();
    await pollUntil(
      s,
      async (remainingMs) => {
        await bringToFront(s, host);
        const screen = await screenInSpace(s, host);
        if (screen === 'modes') return true;
        if (await confirmClosingSetup(ui)) return null;
        await pressOnce(screen, remainingMs, () =>
          pressWhileShown(ui.get(Handles.navBack), () =>
            tapSpaceBarControl(ui, Handles.navBack, SPACE_WAIT_MS)
          )
        );
        return null;
      },
      {
        maxMs: 15_000,
        stepMs: 1,
        description: `${host} reaches the mode list`,
      }
    );
    await showGameSessions(s, host, gameId);
  },
});

export const answerGameBack = scenarioAction({
  name: 'answerGameBack',
  act: async (s, actor: string, answer: 'stay' | 'confirm') => {
    await (await actorUi(s, actor)).get(`game-back-${answer}`).tap();
    await s.session.waitForIdle();
  },
});

export async function gameBackOffered(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const ui = await actorUi(s, actor);
  if (!(await ui.get('game-back-stay').isVisible())) return null;
  return ui.get('game-back-confirm').text();
}

export const GAME_NAVIGATION_ACTIONS = [
  answerGameBack,
  openSpaceMode,
  selectModeGame,
  openGameChoice,
  goBackInGame,
  openGameSessions,
  switchSpaceGame,
];
