import {
  claimActorUsername,
  signInWithGoogleAsAccount,
  signOut,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  backToTabs,
  openAccount,
} from '@product/test-world-harness/shell-actions';
import { signOutEverywhere } from '@product/test-world-harness/sign-in-method-actions';
import { begun } from './belief';
import type { Device, Person } from './cast';
import {
  DEVICES,
  GUEST,
  isPerson,
  memberOn,
  PEOPLE,
  SHARED_TABLET,
} from './cast';
import { could, defineChoice, perform } from './commands';
import { carryOut, mayForgetUnsent } from './errands';
import type { JourneyModel } from './journey-model';
import { holderOf, personOn } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { bePatient, isDisturbed, isOnline } from './journey-world';

const SIGNED_OUT_ELSEWHERE_WITHIN_MS = 150_000;

function guestIsInASpace({ spaces }: JourneyModel, device: Device): boolean {
  const guest = memberOn(device, GUEST);
  return spaces.some(({ host, status, visitors }) => {
    const visitor = visitors.get(guest);
    return (
      could(status, 'open') &&
      (host === guest || (visitor !== undefined && could(visitor, 'in')))
    );
  });
}

function isUnoccupied(world: JourneyWorld, device: Device): boolean {
  return (
    world.model.devices[device].at === null &&
    !guestIsInASpace(world.model, device) &&
    world.model.devices[device].app !== 'closed'
  );
}

function belongsTo(device: Device): readonly Person[] {
  return isPerson(device) ? [device] : PEOPLE;
}

export async function signInOn(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device,
  person: Person
): Promise<void> {
  const { model } = world;
  const facts = model.devices[device];
  const first = !model.accounts.has(person);
  await carryOut(s, {
    device,
    doing: `signing in as ${person}`,
    offered: true,
    effects: [begun(facts.holder, { kind: 'sign in', person })],
    gesture: async () => {
      await perform(backToTabs, s, device);
      await perform(signInWithGoogleAsAccount, s, device, person);
      await perform(backToTabs, s, device);
      if (!first) return;
      await perform(claimActorUsername, s, person);
      await perform(backToTabs, s, device);
    },
    done: () => {
      model.accounts.add(person);
      facts.earlier.add(person);
      facts.app = 'open';
    },
  });
}

const signIn = defineChoice<[Device, Person]>({
  name: 'signIn',
  weight: 3,
  leadsTo: [
    'signOut',
    'signOutEverywhere',
    'askToBeFriends',
    'blockPerson',
    'lookAtInbox',
    'searchFor',
  ],
  options: (world) =>
    DEVICES.filter(
      (device) =>
        holderOf(world.model, device) === GUEST &&
        isUnoccupied(world, device) &&
        isOnline(world, device)
    ).flatMap((device) =>
      belongsTo(device)
        .filter(
          (person) =>
            world.model.accounts.has(person) ||
            (device !== SHARED_TABLET && !isDisturbed(world, device))
        )
        .map((person): [Device, Person] => [device, person])
    ),
  act: signInOn,
});

function devicesWithAnAccount(world: JourneyWorld): readonly Device[] {
  return DEVICES.filter(
    (device) =>
      personOn(world.model, device) !== null && isUnoccupied(world, device)
  );
}

const signOutHere = defineChoice<[Device]>({
  name: 'signOut',
  weight: 3,
  options: (world) =>
    devicesWithAnAccount(world).map((device): [Device] => [device]),
  act: async (s, world, device) => {
    const { holder } = world.model.devices[device];
    const person = personOn(world.model, device);
    mayForgetUnsent(world, [device]);
    await carryOut(s, {
      device,
      doing: 'signing out',
      offered: true,
      effects: [begun(holder, { kind: 'sign out' })],
      gesture: async () => {
        await perform(backToTabs, s, device);
        await perform(openAccount, s, device);
        await perform(signOut, s, device);
        await perform(backToTabs, s, device);
      },
      done: () => {
        if (person === null) return;
        for (const space of world.model.spaces)
          if (space.host === person) space.hostDevices.delete(device);
      },
    });
  },
});

const signOutOnEveryDevice = defineChoice<[Device]>({
  name: 'signOutEverywhere',
  weight: 2,
  options: (world) =>
    devicesWithAnAccount(world)
      .filter((device) => {
        const person = personOn(world.model, device);
        return (
          isOnline(world, device) &&
          DEVICES.every(
            (other) =>
              personOn(world.model, other) !== person ||
              world.model.devices[other].at === null
          )
        );
      })
      .map((device): [Device] => [device]),
  act: async (s, world, device) => {
    const { model } = world;
    const person = personOn(model, device);
    if (person === null) return;
    mayForgetUnsent(
      world,
      DEVICES.filter((other) => could(model.devices[other].holder, person))
    );
    await carryOut(s, {
      device,
      doing: 'signing out everywhere',
      offered: true,
      effects: DEVICES.map((other) =>
        begun(model.devices[other].holder, { kind: 'end everywhere', person })
      ),
      gesture: async () => {
        await perform(backToTabs, s, device);
        await perform(signOutEverywhere, s, device);
        await perform(backToTabs, s, device);
      },
      done: () => {
        for (const space of model.spaces)
          if (space.host === person) space.hostDevices.clear();
        bePatient(world, SIGNED_OUT_ELSEWHERE_WITHIN_MS);
      },
    });
  },
});

export const ACCOUNT_COMMANDS = [signIn, signOutHere, signOutOnEveryDevice];
