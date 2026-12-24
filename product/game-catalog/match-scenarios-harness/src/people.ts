import type { JsonValue } from '@platform/test-runtime-shared/json';

export const PEOPLE = ['ann', 'bob', 'cat', 'dan'] as const;

export type Person = (typeof PEOPLE)[number];

export type Device = {
  readonly id: string;
  readonly person: Person;
};

export const DEVICES: readonly Device[] = PEOPLE.flatMap((person) => [
  { id: `${person}-phone`, person },
  { id: `${person}-laptop`, person },
]);

export function spaceOf(person: string): string {
  return `space-of-${person}`;
}

export function deviceNamed(id: JsonValue): Device | null {
  return DEVICES.find((device) => device.id === id) ?? null;
}
