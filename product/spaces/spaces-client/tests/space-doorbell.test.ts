import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createControllableWindowFocus } from '@platform/device-shared/window-focus';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import {
  createSpaceDoorbell,
  whenAddressSelected,
  whenCompanyAwaited,
} from '@product/space-doorbell-client/space-doorbell';

function quietDevice() {
  const { clock, timers } = createHarnessClock();
  const page = createControllableLifecycle();
  const window = createControllableWindowFocus();
  const serverDemand = createServerDemand();
  const reasons: string[] = [];
  serverDemand.onNeeded((reason) => reasons.push(reason));
  const doors = new Map<string, () => void>();
  const env = {
    timers,
    lifecycle: page.lifecycle,
    windowFocus: window.windowFocus,
    serverDemand,
    doorbells: {
      listen: (door: string, onRing: () => void) => {
        doors.set(door, onRing);
        return () => {
          doors.delete(door);
        };
      },
      ring: async (door: string) => {
        doors.get(door)?.();
      },
    },
  };
  let notices = 0;
  return {
    env,
    page,
    window,
    reasons,
    doors,
    notice: (): void => {
      notices += 1;
    },
    notices: () => notices,
    pass: (ms: number) => clock.advance(ms),
  };
}

describe('the doorbell of a space', () => {
  test('is silent until someone may be on their way', async () => {
    const device = quietDevice();
    const doorbell = createSpaceDoorbell(device.env, 'garden');
    await device.env.doorbells.ring('space:garden');
    expect(device.reasons).toEqual([]);
    doorbell.listen();
    doorbell.listen();
    expect(device.doors.size).toBe(1);
    expect(device.reasons).toEqual([]);
    await device.env.doorbells.ring('space:garden');
    expect(device.reasons).toEqual(['visitor']);
  });

  test('is not needed once the server knows the space', () => {
    const device = quietDevice();
    const doorbell = createSpaceDoorbell(device.env, 'garden');
    doorbell.listen();
    device.env.serverDemand.need('shared-link');
    expect(device.doors.size).toBe(0);
    doorbell.listen();
    expect(device.doors.size).toBe(0);
  });

  test('stops when the space is left', () => {
    const device = quietDevice();
    const doorbell = createSpaceDoorbell(device.env, 'garden');
    doorbell.listen();
    doorbell.stop();
    expect(device.doors.size).toBe(0);
  });
});

describe('selecting the address of a space', () => {
  test('means the link may be on its way', () => {
    const device = quietDevice();
    whenAddressSelected(device.env, device.notice);
    device.window.setFocused(false);
    device.pass(499);
    expect(device.notices()).toBe(0);
    device.pass(1);
    expect(device.notices()).toBe(1);
  });

  test('is not confused with switching to another tab', () => {
    const device = quietDevice();
    whenAddressSelected(device.env, device.notice);
    device.window.setFocused(false);
    device.page.setForeground(false);
    device.pass(60_000);
    expect(device.notices()).toBe(0);
  });

  test('is not confused with a short interruption', () => {
    const device = quietDevice();
    whenAddressSelected(device.env, device.notice);
    device.window.setFocused(false);
    device.pass(300);
    device.window.setFocused(true);
    device.pass(60_000);
    expect(device.notices()).toBe(0);
  });

  test('no longer matters once the space is closed', () => {
    const device = quietDevice();
    const stop = whenAddressSelected(device.env, device.notice);
    device.window.setFocused(false);
    stop();
    device.pass(60_000);
    device.window.setFocused(true);
    device.window.setFocused(false);
    device.pass(60_000);
    expect(device.notices()).toBe(0);
  });

  test('cannot happen in an app without an address bar', () => {
    const { env, pass, notice, notices, window } = quietDevice();
    const { windowFocus: _none, ...app } = env;
    whenAddressSelected(app, notice);
    window.setFocused(false);
    pass(60_000);
    expect(notices()).toBe(0);
  });
});

describe('waiting at the menu of a space', () => {
  test('for a while means waiting for company', () => {
    const device = quietDevice();
    whenCompanyAwaited(device.env, device.notice);
    device.pass(19_999);
    expect(device.notices()).toBe(0);
    device.pass(1);
    expect(device.notices()).toBe(1);
  });

  test('and leaving the app means the link may be on its way', () => {
    const device = quietDevice();
    whenCompanyAwaited(device.env, device.notice);
    device.page.setForeground(false);
    expect(device.notices()).toBe(1);
  });

  test('ends when a game is chosen', () => {
    const device = quietDevice();
    const stop = whenCompanyAwaited(device.env, device.notice);
    device.pass(5_000);
    stop();
    device.page.setForeground(false);
    device.pass(60_000);
    expect(device.notices()).toBe(0);
  });

  test('does not count while the app was never shown', () => {
    const device = quietDevice();
    device.page.setForeground(false);
    whenCompanyAwaited(device.env, device.notice);
    device.pass(60_000);
    expect(device.notices()).toBe(0);
  });
});
