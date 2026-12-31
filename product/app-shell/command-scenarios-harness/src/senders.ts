import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Device } from '@product/command-contents-harness/people';
import { NOBODY } from '@product/command-contents-harness/people';
import { oneOf, weighted } from '@product/product-server-harness/arguments';
import {
  commandNamed,
  fieldsOf,
} from '@product/product-server-harness/commands';
import { decisionOn, hasRight } from '@product/product-server-harness/rights';
import { nowOn } from '@product/product-server-harness/stage';
import type { Asked } from './envelopes';
import { argumentsAsOf } from './envelopes';
import type { World } from './world';
import { deviceNamed, signInOf } from './world';

export type Request = Pick<Asked, 'name' | 'recipe' | 'near'>;
export type Choose = (world: World, request: Request, rng: Rng) => Device;

const OFFLINE_SHARE = 0.25;

export const devicesInUse = ({ point, gone }: World): readonly Device[] =>
  point.devices.filter(({ person }) => !gone.has(person));

function mayDoThis(world: World, request: Request, device: Device): boolean {
  const { memory, gone, stage } = world;
  const signIn = signInOf(world, device);
  const nowMs = nowOn(stage);
  const { answer } = decisionOn({
    nowMs,
    before: memory.contents,
    device,
    command: request.name,
    args: fieldsOf(argumentsAsOf(world, device, request)),
    isGone: gone.has(device.person),
    proofAgesMs: signIn === null ? [] : [nowMs - signIn.atMs],
  });
  return answer === 'yes';
}

export const mostlyThoseWhoMay: Choose = (world, request, rng) => {
  const { name } = request;
  const { needsConnection } = commandNamed(name);
  const isOffline = (device: Device) => world.offline.has(device.name);
  const devices = devicesInUse(world).filter(
    (device) => !needsConnection || !isOffline(device)
  );
  const offline = devices.filter(isOffline);
  const isLater = offline.length > 0 && rng.next() < OFFLINE_SHARE;
  const allowed = (isLater ? offline : devices).filter((device) =>
    hasRight(device, name)
  );
  const circles = [
    () => allowed.filter((device) => mayDoThis(world, request, device)),
    () => allowed,
    () => devices,
  ];
  const nearest = weighted(rng, [
    [78, () => 0],
    [12, () => 1],
    [8, () => 2],
    [2, () => 3],
  ]);
  for (const devicesIn of circles.slice(nearest)) {
    const circle = devicesIn();
    if (circle.length > 0) return oneOf(rng, circle);
  }
  return oneOf(rng, world.point.devices);
};

export function everyStanding(
  world: World,
  { name }: Pick<Request, 'name'>,
  rng: Rng
): Device {
  const devices = devicesInUse(world);
  const allowed = devices.filter((device) => hasRight(device, name));
  const others = devices.filter(
    (device) => device.name !== NOBODY && !hasRight(device, name)
  );
  return weighted(rng, [
    [allowed.length > 0 ? 55 : 0, () => oneOf(rng, allowed)],
    [others.length > 0 ? 45 : 0, () => oneOf(rng, others)],
    [3, () => deviceNamed(world, NOBODY)],
  ]);
}
