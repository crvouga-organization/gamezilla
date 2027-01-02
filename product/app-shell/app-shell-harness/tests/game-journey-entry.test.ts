import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { startGameSession } from '@product/app-shell-harness/game-session-journey';
import { openMultiplayerJourney } from '@product/app-shell-harness/multiplayer-journey';
import { offerPong } from '@product/app-shell-harness/recover-game-session-journey.steps';
import { Handles } from '@product/test-ids-shared/handles';

const UNUSED = (): never => {
  throw new Error('Unexpected gesture');
};

function makeNode(
  id: string,
  state: {
    readonly visible: (id: string) => boolean;
    readonly wait: (id: string) => Promise<void>;
    readonly onWait: (
      id: string,
      s: Parameters<DriverNode['wait']>[0]
    ) => Promise<void>;
    readonly onTap: (id: string) => Promise<void>;
    readonly target: () => string;
  }
): DriverNode {
  return {
    get: UNUSED,
    attribute: async (name) =>
      id === Handles.spaceGameSelect && name === 'data-target'
        ? state.target()
        : null,
    tapAt: UNUSED,
    drag: UNUSED,
    layout: UNUSED,
    selectFile: UNUSED,
    input: UNUSED,
    clear: UNUSED,
    key: UNUSED,
    scroll: UNUSED,
    wait: (s) => state.onWait(id, s),
    isVisible: async () => state.visible(id),
    text: UNUSED,
    tap: () => state.onTap(id),
    expect: {
      visible: () => state.wait(id),
      hidden: async () => {},
      text: UNUSED,
    },
  };
}

function device(
  initial: string,
  transitions: Record<string, string>,
  choiceAfterPaint?: string
) {
  let screen = initial;
  const taps: string[] = [];
  let modeReady = false;
  let target = 'connect-four';
  const visible = (id: string): boolean =>
    id === Handles.spaceClose ||
    id === Handles.spaceStart ||
    id === Handles.tabSpaces ||
    id === screen ||
    (id === Handles.spaceGameSelect && screen === choiceAfterPaint) ||
    (id === Handles.navBack && screen === 'play-friend-mode');
  const wait = async (id: string): Promise<void> => {
    screen = transitions[id] ?? screen;
    expect(visible(id) || id === Handles.spacesListReady).toBe(true);
  };
  const onWait = async (
    id: string,
    state: Parameters<DriverNode['wait']>[0]
  ): Promise<void> => {
    if (id !== Handles.spaceMode('multiplayer')) return wait(id);
    expect(state).toBe('enabled');
    expect(screen).toBe('space-modes');
    modeReady = true;
  };
  const onTap = async (id: string): Promise<void> => {
    if (id === Handles.spaceMode('multiplayer')) expect(modeReady).toBe(true);
    taps.push(id);
    if (id === choiceAfterPaint && !visible(id)) await wait(id);
    if (id === Handles.spaceGameOption('chess')) target = 'chess';
    screen = transitions[id] ?? screen;
  };
  const ui: Driver = {
    kind: 'script',
    launch: UNUSED,
    close: UNUSED,
    key: UNUSED,
    snapshotHtml: UNUSED,
    get: (id) =>
      makeNode(id, { visible, wait, onWait, onTap, target: () => target }),
  };
  return { ui, taps };
}

test('multiplayer opens and selects Chess after Find a match is tapped', async () => {
  const mode = Handles.spaceMode('multiplayer');
  const select = Handles.spaceGameSelect;
  const chess = Handles.spaceGameOption('chess');
  const { ui, taps } = device(
    'space-modes',
    {
      [mode]: 'loading-multiplayer',
      [select]: select,
      [chess]: chess,
    },
    chess
  );
  expect(await ui.get(select).isVisible()).toBe(false);
  await openMultiplayerJourney(ui);
  expect(taps).toEqual([
    Handles.tabSpaces,
    Handles.spaceStart,
    mode,
    select,
    chess,
  ]);
});

test('Pong recovery waits for the restored friend entry before going back', async () => {
  const choice = Handles.spaceMode('vs-bot');
  const { ui, taps } = device('loading-pong', {
    'play-friend-mode': 'play-friend-mode',
    [Handles.navBack]: choice,
    'game-session-start': 'game-session-start',
  });
  await offerPong(ui);
  expect(taps).toEqual([Handles.navBack, choice]);
});

test('offline start uses device connectivity when the bot setup has no connection notice', async () => {
  const { ui, taps } = device(Handles.statusConnectionMissing, {});
  await startGameSession(ui);
  expect(taps).toEqual(['game-session-start']);
});
