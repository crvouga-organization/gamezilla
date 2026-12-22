import { present } from '@pkgs/assert-root-shared-ts/present';

export const PEOPLE = ['alice', 'bob', 'carol'] as const;
export type Person = (typeof PEOPLE)[number];

export const SHARED_TABLET = 'tablet';
export const DEVICES = [...PEOPLE, SHARED_TABLET] as const;
export type Device = (typeof DEVICES)[number];

export const GUEST = 'guest';
export type Holder = Person | typeof GUEST;

export type Member = Person | `guest on ${Device}`;

export function isPerson(value: unknown): value is Person {
  return PEOPLE.some((person) => person === value);
}

export function isDevice(value: unknown): value is Device {
  return DEVICES.some((device) => device === value);
}

export function withoutNames(text: string): string {
  return DEVICES.reduce(
    (rest, name) => rest.replaceAll(name, 'somebody'),
    text
  );
}

export function memberOn(device: Device, holder: Holder): Member {
  return holder === GUEST ? `guest on ${device}` : holder;
}

export type Pair = readonly [first: Person, second: Person];

export const PAIRS: readonly Pair[] = PEOPLE.flatMap((first, index) =>
  PEOPLE.slice(index + 1).map((second): Pair => [first, second])
);

export type Side = 'first' | 'second';

export function pairOf(
  one: Person,
  other: Person
): { readonly pair: Pair; readonly side: Side } {
  const pair = present(
    PAIRS.find((known) => known.includes(one) && known.includes(other)),
    `${one} and ${other}`
  );
  return { pair, side: pair[0] === one ? 'first' : 'second' };
}
