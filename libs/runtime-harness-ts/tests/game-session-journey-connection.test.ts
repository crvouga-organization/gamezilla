import { expect, test } from 'bun:test';
import {
  prepareGameSession,
  startGameSession,
  startGameSessionAgainstBot,
} from '@libs/runtime-harness-ts/game-session-journey';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const JOURNEYS: readonly (readonly [(ui: Driver) => Promise<void>, string])[] =
  [[prepareGameSession, 'game-session-start']];

type ConnectionState = {
  connected: boolean;
  readonly available: boolean;
  readonly first: string;
  readonly taps: string[];
  readonly visible: string[];
};

const unusedConnectionGesture = (): never => {
  throw new Error('unused gesture');
};

function connectingNode(state: ConnectionState, id: string): DriverNode {
  return {
    get: unusedConnectionGesture,
    attribute: unusedConnectionGesture,
    tapAt: unusedConnectionGesture,
    drag: unusedConnectionGesture,
    layout: unusedConnectionGesture,
    selectFile: () => Promise.resolve(),
    input: unusedConnectionGesture,
    clear: unusedConnectionGesture,
    key: unusedConnectionGesture,
    scroll: unusedConnectionGesture,
    wait: unusedConnectionGesture,
    isVisible: unusedConnectionGesture,
    text: unusedConnectionGesture,
    tap: () => {
      state.taps.push(id);
      if (!state.connected && id === state.first)
        return Promise.reject(new Error('connection needed'));
      return Promise.resolve();
    },
    expect: {
      visible: () => {
        if (id === state.first) {
          if (!state.connected)
            return Promise.reject(new Error('connection needed'));
          state.visible.push(id);
        }
        return Promise.resolve();
      },
      hidden: () =>
        new Promise<void>((resolve) => {
          if (id !== 'game-session-connection-needed')
            throw new Error(`unexpected wait: ${id}`);
          if (!state.available) throw new Error('room did not connect');
          state.connected = true;
          resolve();
        }),
      text: () => Promise.resolve(),
    },
  };
}

function connectingDevice(
  available = true,
  first = ''
): {
  ui: Driver;
  taps: string[];
  visible: string[];
} {
  const state: ConnectionState = {
    connected: false,
    available,
    first,
    taps: [],
    visible: [],
  };
  const ui: Driver = {
    kind: 'script',
    launch: unusedConnectionGesture,
    close: unusedConnectionGesture,
    key: unusedConnectionGesture,
    snapshotHtml: unusedConnectionGesture,
    get: (id: string) => connectingNode(state, id),
  };
  return { ui, taps: state.taps, visible: state.visible };
}

test('bot play can start locally without waiting for the room', async () => {
  const { ui, taps } = connectingDevice(false);
  await startGameSessionAgainstBot(ui);
  expect(taps).toEqual([
    Handles.gameMenu('chess'),
    Handles.gameChoice('vs-bot'),
    'game-session-start',
  ]);
});

test.each(JOURNEYS)(
  '%p waits for a fresh room before checking the start button (regression: game-session-journey-before-room-connected)',
  async (journey, choice) => {
    const { ui, taps, visible } = connectingDevice(true, choice);
    await journey(ui);
    expect(visible).toContain(choice);
    expect(taps).not.toContain(choice);
  }
);

test.each(JOURNEYS)(
  '%p fails without sending a choice when the room never connects',
  async (journey, choice) => {
    const { ui, taps } = connectingDevice(false, choice);
    await expect(journey(ui)).rejects.toThrow('room did not connect');
    expect(taps).not.toContain(choice);
  }
);

test('the offline start gesture still attempts the choice while disconnected', async () => {
  const { ui, taps } = connectingDevice(false);
  await startGameSession(ui);
  expect(taps).toEqual(['game-session-start']);
});

test('the offline start waits for the device to observe the network cut (regression: health-offline-existing-room-socket)', async () => {
  const { ui, taps } = connectingDevice(false);
  let disconnect = () => {};
  const disconnected = new Promise<void>((resolve) => {
    disconnect = resolve;
  });
  const get = ui.get.bind(ui);
  const delayed: Driver = {
    ...ui,
    get: (id) => {
      const node = get(id);
      return id === Handles.statusConnectionMissing
        ? { ...node, expect: { ...node.expect, visible: () => disconnected } }
        : node;
    },
  };
  const starting = startGameSession(delayed);
  await Promise.resolve();
  expect(taps).toEqual([]);
  disconnect();
  await starting;
  expect(taps).toEqual(['game-session-start']);
});
