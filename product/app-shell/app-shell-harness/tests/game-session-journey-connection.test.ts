import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import {
  prepareGameSession,
  startGameSession,
  startGameSessionAgainstBot,
} from '@product/app-shell-harness/game-session-journey';
import { Handles } from '@product/test-ids-shared/handles';

const JOURNEYS: ReadonlyArray<
  readonly [(ui: Driver) => Promise<void>, string]
> = [[prepareGameSession, 'game-session-start']];

const UNUSED = (): never => {
  throw new Error('unused gesture');
};

function makeConnectingNode(
  id: string,
  state: {
    readonly first: string;
    readonly available: boolean;
    readonly isConnected: () => boolean;
    readonly connect: () => void;
    readonly taps: string[];
    readonly enabled: string[];
  }
): DriverNode {
  return {
    get: UNUSED,
    attribute: async (name) =>
      id === Handles.spaceGameSelect && name === 'data-target' ? 'chess' : null,
    tapAt: UNUSED,
    drag: UNUSED,
    layout: UNUSED,
    selectFile: async () => {},
    input: UNUSED,
    clear: UNUSED,
    key: UNUSED,
    scroll: UNUSED,
    wait: async (s) => {
      if (id !== state.first || s !== 'enabled')
        throw new Error('unexpected wait');
      if (!state.isConnected()) throw new Error('connection needed');
      state.enabled.push(id);
    },
    isVisible: UNUSED,
    text: UNUSED,
    tap: async () => {
      state.taps.push(id);
      if (!state.isConnected() && id === state.first)
        throw new Error('connection needed');
    },
    expect: {
      visible: async () => {
        if (id === state.first) throw new Error('expected an enabled button');
      },
      hidden: async () => {
        if (id !== 'game-session-connection-needed')
          throw new Error(`unexpected wait: ${id}`);
        if (!state.available) throw new Error('room did not connect');
        state.connect();
      },
      text: async () => {},
    },
  };
}

function connectingDevice(
  available = true,
  first = ''
): {
  ui: Driver;
  taps: string[];
  enabled: string[];
} {
  let connected = false;
  const taps: string[] = [];
  const enabled: string[] = [];
  const ui: Driver = {
    kind: 'script',
    launch: UNUSED,
    close: UNUSED,
    key: UNUSED,
    snapshotHtml: UNUSED,
    get: (id: string) =>
      makeConnectingNode(id, {
        first,
        available,
        isConnected: () => connected,
        connect: () => {
          connected = true;
        },
        taps,
        enabled,
      }),
  };
  return { ui, taps, enabled };
}

test('bot play can start locally without waiting for the room', async () => {
  const { ui, taps } = connectingDevice(false);
  await startGameSessionAgainstBot(ui);
  expect(taps).toEqual([Handles.spaceMode('vs-bot'), 'game-session-start']);
});

test.each(JOURNEYS)(
  '%p waits for a fresh room before checking the start button (regression: game-session-journey-before-room-connected)',
  async (journey, choice) => {
    const { ui, taps, enabled } = connectingDevice(true, choice);
    await journey(ui);
    expect(enabled).toContain(choice);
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
