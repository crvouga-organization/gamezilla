import { describe, expect, test } from 'bun:test';
import type {
  HeldPush,
  PushConsent,
  PushPort,
} from '@platform/device-shared/push';
import {
  createPushSwitch,
  type OfferedPush,
} from '@product/notifications-client/push-switch';
import { createRoot, createSignal, flush } from 'solid-js';

const KEY = 'server-key';

function address(name: string, serverKey = KEY): HeldPush {
  return {
    endpoint: `https://fcm.googleapis.com/${name}`,
    messageKey: 'key',
    messageSecret: 'secret',
    serverKey,
  };
}

const PHONE = address('phone');

type Start = {
  readonly consent?: PushConsent;
  readonly answer?: PushConsent;
  readonly held?: HeldPush | null;
  readonly recorded?: string | null;
  readonly turnedOn?: boolean;
  readonly setup?: OfferedPush | null;
  readonly needsInstall?: boolean;
  readonly upToDate?: boolean;
};

type Step = 'take' | 'server' | 'release';

function pretendBrowser(
  start: Start,
  asked: string[],
  fail: (step: Step) => void
) {
  let consent = start.consent ?? 'default';
  let held = start.held ?? null;
  let taken = 0;
  const port: PushPort = {
    needsInstall: start.needsInstall ?? false,
    consent: () => consent,
    askConsent: async () => {
      asked.push('consent');
      consent = consent === 'default' ? (start.answer ?? 'granted') : consent;
      return consent;
    },
    held: async () => held,
    take: async (serverKey) => {
      asked.push('take');
      fail('take');
      if (held?.serverKey !== serverKey)
        held = address(`new-${++taken}`, serverKey);
      return held;
    },
    release: async () => {
      asked.push('release');
      fail('release');
      held = null;
    },
    onOpened: () => () => undefined,
  };
  return {
    port,
    setConsent: (next: PushConsent) => {
      consent = next;
    },
  };
}

function known(
  endpoint: string | null,
  turnedOn = endpoint !== null
): OfferedPush {
  return { serverKey: KEY, endpoint, turnedOn };
}

function openSwitch(
  start: Start,
  port: PushPort,
  tellServer: (what: string) => void
) {
  return createRoot((dispose) => {
    const [setup, setSetup] = createSignal<OfferedPush | null>(
      start.setup === undefined
        ? known(start.recorded ?? null, start.turnedOn)
        : start.setup,
      { ownedWrite: true }
    );
    const [upToDate, setUpToDate] = createSignal(start.upToDate ?? true);
    const push = createPushSwitch({
      port,
      setup,
      upToDate,
      turnOn: async ({ endpoint, renewal }) =>
        tellServer(
          `server ${renewal ? 'renews' : 'on'} ${endpoint.split('/').at(-1) ?? ''}`
        ),
      turnOff: async (everywhere) =>
        tellServer(everywhere ? 'server off everywhere' : 'server off'),
    });
    return { push, setSetup, setUpToDate, dispose };
  });
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    flush();
    await Promise.resolve();
  }
  flush();
}

async function openDevice(start: Start = {}) {
  const asked: string[] = [];
  const problems = new Set<Step>();
  const fail = (step: Step) => {
    if (problems.has(step)) throw new Error(`${step} failed`);
  };
  const { port, setConsent } = pretendBrowser(start, asked, fail);
  const world = openSwitch(start, port, (what) => {
    asked.push(what);
    fail('server');
  });
  await settle();
  return {
    ...world,
    asked,
    problems,
    settle,
    setConsent,
    see: () => ({ state: world.push.state(), on: world.push.on() }),
    flip: async (on: boolean) => {
      const done = world.push.change(on);
      await settle();
      await done;
      await settle();
    },
  };
}

describe('turning on the notices outside the app', () => {
  test('asks, takes an address, tells the server, and is on before the server answers again', async () => {
    const device = await openDevice();
    expect(device.see()).toEqual({ state: 'off', on: false });
    expect(device.push.neverAsked()).toBe(true);
    await device.flip(true);
    expect(device.asked).toEqual(['consent', 'take', 'server on new-1']);
    expect(device.see()).toEqual({ state: 'on', on: true });
    expect(device.push.neverAsked()).toBe(false);

    device.setSetup(known(address('new-1').endpoint));
    await device.settle();
    expect(device.see()).toEqual({ state: 'on', on: true });
  });

  test('asks the person in the same moment as the tap', async () => {
    const device = await openDevice();
    void device.push.change(true);
    expect(device.asked).toEqual(['consent']);
    await device.settle();
  });

  test('shows the wish while it is carried out, and hears no second tap', async () => {
    const device = await openDevice();
    void device.push.change(true);
    flush();
    expect(device.see()).toEqual({ state: 'off', on: true });
    void device.push.change(false);
    await device.settle();
    expect(device.see()).toEqual({ state: 'on', on: true });
  });

  test.each([
    ['denied', 'blocked'],
    ['default', 'off'],
  ] as const)('stays off when the person answers %s', async (answer, state) => {
    const device = await openDevice({ answer });
    await device.flip(true);
    expect(device.asked).toEqual(['consent']);
    expect(device.see()).toEqual({ state, on: false });
    expect(device.push.failed()).toBe(false);
  });

  test.each(['take', 'server'] as const)(
    'says so when it could not be turned on (%s), and works on the next try',
    async (step) => {
      const device = await openDevice();
      device.problems.add(step);
      await device.flip(true);
      expect(device.push.failed()).toBe(true);
      expect(device.see()).toEqual({ state: 'off', on: false });
      device.problems.clear();
      await device.flip(true);
      expect(device.push.failed()).toBe(false);
      expect(device.see()).toEqual({ state: 'on', on: true });
    }
  );
});

describe('the switch for notices outside the app', () => {
  test('tells the server and gives the address up when it is turned off', async () => {
    const held = address('phone');
    const device = await openDevice({
      consent: 'granted',
      held,
      recorded: held.endpoint,
    });
    expect(device.see()).toEqual({ state: 'on', on: true });
    expect(device.asked).toEqual([]);
    device.problems.add('release');
    await device.flip(false);
    expect(device.asked).toEqual(['server off', 'release']);
    expect(device.see()).toEqual({ state: 'off', on: false });
  });

  test('stays on when the choice to turn it off could not be kept', async () => {
    const held = address('phone');
    const device = await openDevice({
      consent: 'granted',
      held,
      recorded: held.endpoint,
    });
    device.problems.add('server');
    await device.flip(false);
    expect(device.asked).toEqual(['server off']);
    expect(device.see()).toEqual({ state: 'on', on: true });
    expect(device.push.failed()).toBe(true);
    expect(device.push.failedEverywhere?.()).toBe(false);
  });

  test('turns off by itself when the server no longer knows the device', async () => {
    const held = address('phone');
    const device = await openDevice({
      consent: 'granted',
      held,
      recorded: held.endpoint,
    });
    device.setSetup(known(null));
    await device.settle();
    expect(device.see()).toEqual({ state: 'off', on: false });
    expect(device.asked).toEqual([]);
  });

  test('is ready once the person has lifted the block', async () => {
    const device = await openDevice({ consent: 'denied' });
    expect(device.see().state).toBe('blocked');
    device.setConsent('default');
    await device.push.look();
    await device.settle();
    expect(device.see().state).toBe('off');
  });

  test.each([
    ['checking', { setup: null }],
    ['needs-install', { needsInstall: true }],
  ] as const)('is %s when it is %p', async (state, start) => {
    expect((await openDevice(start)).see()).toEqual({ state, on: false });
  });
});

describe('turning off notices on all devices', () => {
  test.each([
    ['off', { consent: 'default' }],
    ['blocked', { consent: 'denied' }],
    ['needs-install', { needsInstall: true }],
    ['on', { consent: 'granted', held: PHONE, recorded: PHONE.endpoint }],
  ] as const)(
    'a refusal leaves this device %s and allows a retry',
    async (state, start) => {
      const device = await openDevice(start);
      const neverAsked = device.push.neverAsked();
      device.problems.add('server');
      const first = device.push.change(false, true);
      void device.push.change(false, true);
      flush();
      expect(device.push.pending?.()).toBe('everywhere');
      expect(device.see()).toEqual({ state, on: state === 'on' });
      void device.push.change(true);
      await first;
      await device.settle();
      expect(device.asked).toEqual(['server off everywhere']);
      expect(device.see()).toEqual({ state, on: state === 'on' });
      expect(device.push.pending?.()).toBeNull();
      expect(device.push.failedEverywhere?.()).toBe(true);
      expect(device.push.failed()).toBe(false);

      device.problems.clear();
      const retry = device.push.change(false, true);
      flush();
      expect(device.push.pending?.()).toBe('everywhere');
      expect(device.push.failedEverywhere?.()).toBe(false);
      await retry;
      await device.settle();
      expect(device.asked).toEqual([
        'server off everywhere',
        'server off everywhere',
        'release',
      ]);
      expect(device.see()).toEqual({
        state: state === 'on' ? 'off' : state,
        on: false,
      });
      expect(device.push.pending?.()).toBeNull();
      expect(device.push.failedEverywhere?.()).toBe(false);
      expect(device.push.neverAsked()).toBe(neverAsked);
    }
  );
});

describe('local changes alongside the all-device action', () => {
  test('changing this device does not dismiss an all-device failure', async () => {
    const device = await openDevice();
    device.problems.add('server');
    await device.push.change(false, true);
    await device.settle();
    device.problems.clear();
    await device.flip(true);
    expect(device.see()).toEqual({ state: 'on', on: true });
    expect(device.push.failed()).toBe(false);
    expect(device.push.failedEverywhere?.()).toBe(true);
  });

  test('a refused request does not cancel the initial device check', async () => {
    const start = {
      consent: 'granted',
      held: PHONE,
      recorded: PHONE.endpoint,
    } as const;
    const { port } = pretendBrowser(start, [], () => undefined);
    const { push, dispose } = openSwitch(start, port, () => {
      throw new Error('Change refused');
    });
    await push.change(false, true);
    await settle();
    expect(push.state()).toBe('on');
    expect(push.failedEverywhere?.()).toBe(true);
    dispose();
  });
});

describe('a device that lost its address', () => {
  test.each([
    ['the browser lost it', null, 'new-1'],
    ['the browser has another one', address('other'), 'other'],
    ['the server has a new key', address('phone', 'old-key'), 'new-1'],
  ])('gets one without a question when %s', async (_why, held, next) => {
    const device = await openDevice({
      consent: 'granted',
      held,
      recorded: PHONE.endpoint,
    });
    expect(device.asked).toEqual(['take', `server renews ${next}`]);
    device.setSetup(known(address(next).endpoint));
    await device.settle();
    expect(device.see()).toEqual({ state: 'on', on: true });
  });

  test('gives up the one its push service no longer knows', async () => {
    const device = await openDevice({
      consent: 'granted',
      held: PHONE,
      recorded: PHONE.endpoint,
    });
    expect(device.asked).toEqual([]);
    device.setSetup(known(null, true));
    await device.settle();
    expect(device.asked).toEqual(['release', 'take', 'server renews new-1']);
    device.setSetup(known(address('new-1').endpoint));
    await device.settle();
    expect(device.see()).toEqual({ state: 'on', on: true });
  });

  test('is renewed once, and can still be turned on by hand', async () => {
    const device = await openDevice({
      consent: 'granted',
      held: PHONE,
      turnedOn: true,
    });
    device.setSetup(known('https://example.com/lost'));
    await device.settle();
    expect(device.asked).toEqual(['release', 'take', 'server renews new-1']);
    await device.flip(true);
    expect(device.asked.slice(3)).toEqual([
      'consent',
      'take',
      'server on new-1',
    ]);
    expect(device.see()).toEqual({ state: 'on', on: true });
  });
});

describe('a device that seems to have lost its address', () => {
  test('waits until the server has answered since the app was opened', async () => {
    const device = await openDevice({
      consent: 'granted',
      recorded: PHONE.endpoint,
      upToDate: false,
    });
    expect(device.asked).toEqual([]);
    device.setUpToDate(true);
    await device.settle();
    expect(device.asked).toEqual(['take', 'server renews new-1']);
  });

  test('is off when the server says it was turned off meanwhile', async () => {
    const device = await openDevice({
      consent: 'granted',
      recorded: PHONE.endpoint,
    });
    device.setSetup(known(null));
    await device.settle();
    expect(device.see()).toEqual({ state: 'off', on: false });
  });

  test('stays quiet when it cannot be renewed', async () => {
    const device = await openDevice({
      consent: 'default',
      recorded: PHONE.endpoint,
    });
    expect(device.asked).toEqual([]);
    expect(device.push.failed()).toBe(false);
  });

  test('is not turned on again after the person turned it off', async () => {
    const device = await openDevice({
      consent: 'granted',
      held: PHONE,
      recorded: PHONE.endpoint,
    });
    await device.flip(false);
    expect(device.asked).toEqual(['server off', 'release']);
    device.setUpToDate(false);
    await device.settle();
    device.setUpToDate(true);
    await device.settle();
    expect(device.asked).toHaveLength(2);
    expect(device.see()).toEqual({ state: 'off', on: false });
  });
});
