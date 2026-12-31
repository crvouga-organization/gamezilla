import { askToPlay } from '@product/friends-harness/ask-to-play';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  removeFriend,
  unblockFriend,
} from '@product/friends-harness/friends-actions';
import { showKnownPerson } from '@product/friends-harness/known-person-view';
import {
  blockPerson,
  openPersonFromSearch,
  sendRequestFromProfile,
} from '@product/friends-harness/person-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import type { Begun } from './belief';
import { begun } from './belief';
import type { Device, Person } from './cast';
import { DEVICES, PEOPLE } from './cast';
import type { JourneyCommand } from './commands';
import { could, defineChoice, is, perform } from './commands';
import { carryOut } from './errands';
import type { JourneyModel } from './journey-model';
import { mayBeInside, memberHere, personOn, tieBetween } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { isOnline } from './journey-world';
import { hosts, openOwnSpaceOn, spaceReachedServer } from './space-commands';
import type { TieChoice, TieShown } from './standing-rules';
import { tieShownTo } from './standing-rules';

function beginTie(
  model: JourneyModel,
  one: Person,
  other: Person,
  choice: TieChoice
): Begun {
  const { facts, side } = tieBetween(model, one, other);
  const { declinedToday } = facts;
  if (choice === 'decline') facts.declinedToday = true;
  return begun(facts.tie, { by: side, choice, declinedToday });
}

function whatIsShown(
  model: JourneyModel,
  person: Person,
  other: Person
): readonly TieShown[] {
  const { facts, side } = tieBetween(model, person, other);
  return facts.tie.possible().flatMap((tie) => tieShownTo(tie, side));
}

function meetings(
  world: JourneyWorld,
  shown: readonly TieShown[]
): [Device, Person][] {
  const { model } = world;
  return DEVICES.flatMap((device) => {
    const person = personOn(model, device);
    if (person === null || model.devices[device].at !== null) return [];
    if (!isOnline(world, device)) return [];
    return PEOPLE.filter(
      (other) =>
        other !== person &&
        model.accounts.has(other) &&
        whatIsShown(model, person, other).some((one) => shown.includes(one))
    ).map((other): [Device, Person] => [device, other]);
  });
}

type TieCommand = {
  readonly name: string;
  readonly weight: number;
  readonly leadsTo?: readonly string[];
  readonly choice: TieChoice;
  readonly whenShown: readonly TieShown[];
  readonly doing: (other: Person) => string;
  readonly gesture: (
    s: ProductHarness,
    device: Device,
    other: Person
  ) => Promise<void>;
};

async function openProfile(
  s: ProductHarness,
  device: Device,
  other: Person
): Promise<void> {
  if (!(await showKnownPerson(s, device, other)))
    await perform(openPersonFromSearch, s, device, other);
}

async function choose(
  command: TieCommand,
  s: ProductHarness,
  world: JourneyWorld,
  [device, other]: [Device, Person]
): Promise<void> {
  const { choice, whenShown, doing, gesture } = command;
  const person = personOn(world.model, device);
  if (person === null) return;
  await carryOut(s, {
    device,
    doing: doing(other),
    offered: whatIsShown(world.model, person, other).every((shown) =>
      whenShown.includes(shown)
    ),
    effects: [beginTie(world.model, person, other, choice)],
    gesture: async () => {
      await perform(backToTabs, s, device);
      await gesture(s, device, other);
      await perform(backToTabs, s, device);
    },
  });
}

function tieCommand(command: TieCommand): JourneyCommand {
  const { name, weight, leadsTo = [], whenShown } = command;
  return defineChoice<[Device, Person]>({
    name,
    weight,
    leadsTo,
    options: (world) => meetings(world, whenShown),
    act: (s, world, device, other) =>
      choose(command, s, world, [device, other]),
  });
}

const ASK: TieCommand = {
  name: 'askToBeFriends',
  weight: 16,
  leadsTo: ['acceptRequest', 'declineRequest', 'cancelRequest'],
  choice: 'ask',
  whenShown: ['may ask'],
  doing: (other) => `asking ${other} to be friends`,
  gesture: async (s, device, other) => {
    await perform(sendRequestFromProfile, s, device, other);
  },
};

const ACCEPT: TieCommand = {
  name: 'acceptRequest',
  weight: 10,
  leadsTo: ['removeFriend'],
  choice: 'accept',
  whenShown: ['was asked'],
  doing: (other) => `accepting ${other}'s request`,
  gesture: async (s, device, other) => {
    await perform(acceptFriendRequest, s, device, other);
  },
};

const DECLINE: TieCommand = {
  name: 'declineRequest',
  weight: 14,
  choice: 'decline',
  whenShown: ['was asked'],
  doing: (other) => `declining ${other}'s request`,
  gesture: async (s, device, other) => {
    await perform(declineFriendRequest, s, device, other);
  },
};

const CANCEL: TieCommand = {
  name: 'cancelRequest',
  weight: 8,
  choice: 'cancel',
  whenShown: ['asked'],
  doing: (other) => `cancelling the request to ${other}`,
  gesture: async (s, device, other) => {
    await openProfile(s, device, other);
    await perform(cancelFriendRequest, s, device, other);
  },
};

const REMOVE: TieCommand = {
  name: 'removeFriend',
  weight: 8,
  choice: 'remove',
  whenShown: ['friends'],
  doing: (other) => `removing ${other} as a friend`,
  gesture: async (s, device, other) => {
    await perform(removeFriend, s, device, other);
  },
};

const BLOCK: TieCommand = {
  name: 'blockPerson',
  weight: 2,
  leadsTo: ['unblockPerson'],
  choice: 'block',
  whenShown: ['may ask', 'asked', 'was asked', 'friends'],
  doing: (other) => `blocking ${other}`,
  gesture: async (s, device, other) => {
    await openProfile(s, device, other);
    await perform(blockPerson, s, device, other);
  },
};

const UNBLOCK: TieCommand = {
  name: 'unblockPerson',
  weight: 12,
  choice: 'unblock',
  whenShown: ['blocked'],
  doing: (other) => `unblocking ${other}`,
  gesture: async (s, device, other) => {
    await perform(unblockFriend, s, device, other);
  },
};

export function aliceAsksBob(
  s: ProductHarness,
  world: JourneyWorld
): Promise<void> {
  return choose(ASK, s, world, ['alice', 'bob']);
}

export function bobAccepts(
  s: ProductHarness,
  world: JourneyWorld
): Promise<void> {
  return choose(ACCEPT, s, world, ['bob', 'alice']);
}

export const FRIEND_COMMANDS = [
  ASK,
  ACCEPT,
  DECLINE,
  CANCEL,
  REMOVE,
  BLOCK,
  UNBLOCK,
].map(tieCommand);

function mayBeLive({ spaces }: JourneyModel, person: Person): boolean {
  return spaces.some(
    (space) => could(space.status, 'open') && mayBeInside(space, person)
  );
}

async function knowsOwnSpaces(
  s: ProductHarness,
  world: JourneyWorld,
  device: Device
): Promise<boolean> {
  const member = memberHere(world.model, device);
  if (member === null) return false;
  const known = await Promise.all(
    hosts(world.model, member).map(
      async (space) =>
        is(space.status, 'open') &&
        (device === space.hostDevice ||
          (await spaceReachedServer(s, world, space)))
    )
  );
  return known.every(Boolean);
}

const play = defineChoice<[Device, Person]>({
  name: 'askToPlay',
  weight: 8,
  leadsTo: ['joinSpace', 'stopSpace', 'stepOutOfSpace'],
  options: (world) =>
    meetings(world, ['friends']).filter(
      ([, friend]) => !mayBeLive(world.model, friend)
    ),
  act: async (s, world, device, friend) => {
    const person = personOn(world.model, device);
    if (person === null) return;
    const areFriends = whatIsShown(world.model, person, friend).every(
      (shown) => shown === 'friends'
    );
    await openOwnSpaceOn(s, world, device, {
      doing: `asking ${friend} to play`,
      offered: areFriends && (await knowsOwnSpaces(s, world, device)),
      gesture: async () => {
        await perform(backToTabs, s, device);
        await openProfile(s, device, friend);
        await perform(askToPlay, s, device, friend);
      },
    });
  },
});

export const PLAY_COMMANDS = [play];
