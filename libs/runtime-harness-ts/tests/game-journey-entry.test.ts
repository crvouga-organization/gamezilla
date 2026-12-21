import { expect, test } from 'bun:test';
import { startGameSession } from '@libs/runtime-harness-ts/game-session-journey';
import { openMultiplayerJourney } from '@libs/runtime-harness-ts/multiplayer-journey';
import { offerPong } from '@libs/runtime-harness-ts/recover-game-session-journey.steps';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

function unusedGesture(): never {
  throw new Error('Unexpected gesture');
}

function scriptedNode(
  id: string,
  hooks: {
    readonly visible: (id: string) => boolean;
    readonly wait: (id: string) => Promise<void>;
    readonly onChessReady: (state: unknown) => void;
    readonly onTap: (id: string) => Promise<void>;
  }
): DriverNode {
  return {
    get: unusedGesture,
    attribute: unusedGesture,
    tapAt: unusedGesture,
    drag: unusedGesture,
    layout: unusedGesture,
    selectFile: unusedGesture,
    input: unusedGesture,
    clear: unusedGesture,
    key: unusedGesture,
    scroll: unusedGesture,
    wait: (state) => {
      if (id !== Handles.gameMenu('chess')) return hooks.wait(id);
      hooks.onChessReady(state);
      return Promise.resolve();
    },
    isVisible: () => Promise.resolve(hooks.visible(id)),
    text: unusedGesture,
    tap: () => hooks.onTap(id),
    expect: {
      visible: () => hooks.wait(id),
      hidden: () => Promise.resolve(),
      text: unusedGesture,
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
  let chessReady = false;
  const visible = (id: string): boolean =>
    id === Handles.spaceClose ||
    id === Handles.spaceStart ||
    id === Handles.tabSpaces ||
    id === screen ||
    (id === Handles.navBack && screen === 'play-friend-mode');
  const wait = (id: string): Promise<void> =>
    new Promise<void>((resolve) => {
      screen = transitions[id] ?? screen;
      expect(visible(id) || id === Handles.spacesListReady).toBe(true);

      resolve();
    });
  const onChessReady = (state: unknown): void => {
    expect(state).toBe('enabled');
    expect(screen).toBe('space-games');
    chessReady = true;
  };
  const onTap = async (id: string): Promise<void> => {
    if (id === Handles.gameMenu('chess')) expect(chessReady).toBe(true);
    taps.push(id);
    if (id === choiceAfterPaint && !visible(id)) await wait(id);
    screen = transitions[id] ?? screen;
  };
  const ui: Driver = {
    kind: 'script',
    launch: unusedGesture,
    close: unusedGesture,
    key: unusedGesture,
    snapshotHtml: unusedGesture,
    get: (id) => scriptedNode(id, { visible, wait, onChessReady, onTap }),
  };
  return { ui, taps };
}

test('multiplayer opens when the Chess choices mount after Chess is tapped', async () => {
  const choice = Handles.gameChoice('multiplayer');
  const { ui, taps } = device(
    'space-games',
    {
      [Handles.gameMenu('chess')]: 'loading-chess',
      [choice]: choice,
    },
    choice
  );
  expect(await ui.get(choice).isVisible()).toBe(false);
  await openMultiplayerJourney(ui);
  expect(taps).toEqual([
    Handles.tabSpaces,
    Handles.spaceStart,
    Handles.gameMenu('chess'),
    choice,
  ]);
});

test('Pong recovery waits for the restored friend entry before going back', async () => {
  const choice = Handles.gameChoice('vs-bot');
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
