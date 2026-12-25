import { expect } from 'bun:test';
import type {
  LightCyclesDirection,
  LightCyclesRiderName,
} from '@product/light-cycles-harness/light-cycles-board-view';
import {
  deviceOf,
  switchDevices,
} from '@product/light-cycles-harness/light-cycles-devices';
import { steerLightCyclesRider } from '@product/light-cycles-harness/light-cycles-person-steering';
import { steeringShown } from '@product/light-cycles-harness/light-cycles-reads';
import { deviceControlStatus } from '@product/spaces-harness/space-device-control-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const CAUGHT_UP_MS = 5000;

Given('{actor} has switched devices', (w, person: string) =>
  w.s.apply(switchDevices, person)
);
When('{actor} switches devices', (w, person: string) =>
  w.s.apply(switchDevices, person)
);
When(
  '{actor} steers {lightCyclesRider} {lightCyclesHeading} from her first device',
  (
    w,
    person: string,
    rider: LightCyclesRiderName,
    heading: LightCyclesDirection
  ) =>
    w.s.apply(steerLightCyclesRider, {
      rider,
      heading,
      device: deviceOf(person, 'first'),
    })
);

Then(
  '{actor} can steer {lightCyclesRider} from her other device',
  async (w, person: string, rider: LightCyclesRiderName) => {
    const device = deviceOf(person, 'other');
    const shown = await w.s.until((s) => steeringShown(s, device, rider), {
      maxMs: CAUGHT_UP_MS,
      pred: (steering) => steering.offered,
    });
    expect(shown.status).toMatch(/^(riding|countdown)$/);
  }
);
Then(
  '{actor} can steer {lightCyclesRider} from her first device',
  async (w, person: string, rider: LightCyclesRiderName) => {
    const device = deviceOf(person, 'first');
    const shown = await w.s.until((s) => steeringShown(s, device, rider), {
      maxMs: CAUGHT_UP_MS,
      pred: (steering) => steering.offered,
    });
    expect(shown.status).toMatch(/^(riding|countdown)$/);
  }
);

async function expectMirror(
  w: HarnessWorld,
  device: string,
  rider: LightCyclesRiderName
) {
  await w.s.until((s) => deviceControlStatus(s, device), {
    maxMs: CAUGHT_UP_MS,
    pred: (status) => status === 'following',
  });
  expect(await w.s.read(steeringShown, device, rider)).toEqual({
    offered: false,
    status: 'watching',
  });
}

Then(
  '{actor} cannot steer {lightCyclesRider} from her first device because she rides from her other device',
  (w, person: string, rider: LightCyclesRiderName) =>
    expectMirror(w, deviceOf(person, 'first'), rider)
);
Then(
  '{actor} cannot steer {lightCyclesRider} from her other device because her practice stays on her first device',
  (w, person: string, rider: LightCyclesRiderName) =>
    expectMirror(w, deviceOf(person, 'other'), rider)
);
