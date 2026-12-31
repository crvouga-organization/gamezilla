import { expect } from 'bun:test';
import {
  deviceControlExplanation,
  deviceControlStatus,
  useThisDevice,
  useThisDeviceDisabled,
} from '@product/spaces-harness/space-device-control-ui';
import { Given, Step, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';

Step(
  '{actor} chooses Use this device on her other device',
  async (w, actor: Actor) => {
    await w.s.apply(useThisDevice, otherDevice(actor));
    await w.s.until((s) => deviceControlStatus(s, otherDevice(actor)), {
      pred: (status) => status === 'controlling',
      maxMs: 15_000,
    });
  }
);
Step(
  '{actor} chooses Use this device on her phone',
  async (w, actor: Actor) => {
    await w.s.apply(useThisDevice, actor);
    await w.s.until((s) => deviceControlStatus(s, actor), {
      pred: (status) => status === 'controlling',
      maxMs: 15_000,
    });
  }
);
Step(
  "{actor}'s phone is her controlling device in the space",
  async (w, actor: Actor) => {
    expect(
      await w.s.until((s) => deviceControlStatus(s, actor), {
        pred: (status) => status === 'controlling',
        maxMs: 15_000,
      })
    ).toBe('controlling');
  }
);
Then(
  "{actor}'s other device is her controlling device in the space",
  async (w, actor: Actor) => {
    expect(
      await w.s.until((s) => deviceControlStatus(s, otherDevice(actor)), {
        pred: (status) => status === 'controlling',
        maxMs: 15_000,
      })
    ).toBe('controlling');
  }
);
Then(
  "{actor}'s phone says another device controls",
  async (w, actor: Actor) => {
    const text = await w.s.until((s) => deviceControlExplanation(s, actor), {
      pred: (text) => text?.includes('Another device is in control.') === true,
      maxMs: 15_000,
    });
    expect(text).toContain('Another device is in control.');
  }
);
Then(
  "{actor}'s other device says another device controls",
  async (w, actor: Actor) => {
    const text = await w.s.until(
      (s) => deviceControlExplanation(s, otherDevice(actor)),
      {
        pred: (text) =>
          text?.includes('Another device is in control.') === true,
        maxMs: 15_000,
      }
    );
    expect(text).toContain('Another device is in control.');
  }
);

Then(
  "{actor}'s other device is spectating and says the controlling phone is disconnected",
  async (w, actor: Actor) => {
    const mirror = otherDevice(actor);
    const text = await w.s.until((s) => deviceControlExplanation(s, mirror), {
      pred: (value) =>
        value?.includes('Your other device is disconnected.') === true,
      maxMs: 15_000,
    });
    expect(await w.s.read(deviceControlStatus, mirror)).toBe('following');
    expect(text).toContain('Spectating');
    expect(text).toContain('Your other device is disconnected.');
    expect(text).toContain('Take over');
  }
);

Given("{actor}'s other device is offline", async (w, actor: Actor) => {
  await cutConnection(w, otherDevice(actor));
  await w.s.until((s) => deviceControlStatus(s, otherDevice(actor)), {
    pred: (status) => status === 'offline',
    maxMs: 15_000,
  });
});
Step(
  '{actor} tries Use this device on her other device',
  async (w, actor: Actor) => {
    await w.s.apply(useThisDevice, otherDevice(actor));
  }
);
Then(
  "{actor}'s other device is told taking control needs a connection",
  async (w, actor: Actor) => {
    expect(
      await w.s.read(deviceControlExplanation, otherDevice(actor))
    ).toContain('Reconnect to use this device.');
    expect(await w.s.read(useThisDeviceDisabled, otherDevice(actor))).toBe(
      true
    );
  }
);
