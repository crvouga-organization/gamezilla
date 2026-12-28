import { present } from '@platform/assert-shared/present';
import type { Belief } from './belief';
import { createBelief } from './belief';
import type { Device, Holder, Member, Pair, Person, Side } from './cast';
import { DEVICES, GUEST, isPerson, memberOn, PAIRS, pairOf } from './cast';
import type { GameOperation, GameState, PlayableGame } from './playable-games';
import type { Tie, TieOperation } from './tie-rules';
import { tieAfter } from './tie-rules';

type HolderChange =
  | { readonly kind: 'sign in'; readonly person: Person }
  | { readonly kind: 'sign out' }
  | { readonly kind: 'end everywhere'; readonly person: Person };

export type GameFacts = {
  readonly game: PlayableGame;
  readonly seats: Readonly<Record<Side, Device>>;
  readonly players: Readonly<Record<Side, Member>>;
  readonly progress: Belief<GameState, GameOperation>;
};

export type SpaceFacts = {
  readonly link: string;
  readonly host: Member;
  readonly hostDevice: Device;
  readonly openOn: Set<Device>;
  readonly server: { heardOfIt: boolean };
  readonly status: Belief<'open' | 'stopped', 'stop'>;
  readonly visitors: Map<Member, Belief<'in' | 'out', 'join' | 'leave'>>;
  readonly table: { game: GameFacts | null; puzzles: Device | null };
};

type DeviceFacts = {
  readonly holder: Belief<Holder, HolderChange>;
  readonly earlier: Set<Person>;
  app: 'unopened' | 'open' | 'closed';
  at: SpaceFacts | null;
  door: SpaceFacts | null;
};

export type TieFacts = {
  readonly pair: Pair;
  readonly tie: Belief<Tie, TieOperation>;
  declinedToday: boolean;
};

export type JourneyModel = {
  readonly devices: Readonly<Record<Device, DeviceFacts>>;
  readonly ties: readonly TieFacts[];
  readonly spaces: SpaceFacts[];
  readonly accounts: Set<Person>;
};

function holderAfter(holder: Holder, change: HolderChange): readonly Holder[] {
  if (change.kind === 'sign in') return [change.person];
  if (change.kind === 'sign out') return [GUEST];
  return [holder === change.person ? GUEST : holder];
}

function newDevice(): DeviceFacts {
  return {
    holder: createBelief<Holder, HolderChange>(GUEST, holderAfter),
    earlier: new Set(),
    app: 'unopened',
    at: null,
    door: null,
  };
}

export function createJourneyModel(): JourneyModel {
  return {
    devices: {
      alice: newDevice(),
      bob: newDevice(),
      carol: newDevice(),
      tablet: newDevice(),
    },
    ties: PAIRS.map((pair) => ({
      pair,
      tie: createBelief<Tie, TieOperation>('strangers', tieAfter),
      declinedToday: false,
    })),
    spaces: [],
    accounts: new Set(),
  };
}

export function visitorOf(
  space: SpaceFacts,
  member: Member
): Belief<'in' | 'out', 'join' | 'leave'> {
  const known = space.visitors.get(member);
  if (known !== undefined) return known;
  const visitor = createBelief<'in' | 'out', 'join' | 'leave'>(
    'out',
    (_state, operation) => [operation === 'join' ? 'in' : 'out']
  );
  space.visitors.set(member, visitor);
  return visitor;
}

export function tieBetween(
  model: JourneyModel,
  one: Person,
  other: Person
): { readonly facts: TieFacts; readonly side: Side } {
  const { pair, side } = pairOf(one, other);
  const facts = present(
    model.ties.find((known) => known.pair === pair),
    `the tie of ${pair.join(' and ')}`
  );
  return { facts, side };
}

export function mayBeBlocked(
  model: JourneyModel,
  one: Member,
  other: Member
): boolean {
  if (!isPerson(one) || !isPerson(other)) return false;
  const { tie } = tieBetween(model, one, other).facts;
  return tie.possible().some((state) => state.endsWith('blocked'));
}

export function isKnownOn(
  { hostDevice, server }: SpaceFacts,
  device: Device
): boolean {
  return device === hostDevice || server.heardOfIt;
}

export function mayBeInside(
  { host, visitors }: SpaceFacts,
  member: Member
): boolean {
  return (
    member === host || visitors.get(member)?.possible().includes('in') === true
  );
}

export function goInside(
  { devices }: JourneyModel,
  device: Device,
  space: SpaceFacts
): void {
  devices[device].at = space;
  space.openOn.add(device);
}

export function holderOf(model: JourneyModel, device: Device): Holder | null {
  return model.devices[device].holder.known();
}

export function personOn(model: JourneyModel, device: Device): Person | null {
  const holder = holderOf(model, device);
  return isPerson(holder) ? holder : null;
}

export function memberHere(model: JourneyModel, device: Device): Member | null {
  const holder = holderOf(model, device);
  return holder === null ? null : memberOn(device, holder);
}

export function devicesOf(
  model: JourneyModel,
  member: Member
): readonly Device[] {
  return DEVICES.filter((device) => memberHere(model, device) === member);
}
