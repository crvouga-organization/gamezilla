import { present } from '@pkgs/assert-root-shared-ts/present';
import { HOST, PEOPLE } from './space-people';

export type Place = 'out' | 'listed' | 'in';

export type Deed =
  | 'joined'
  | 'left'
  | 'was removed'
  | 'was added'
  | 'deleted the account'
  | 'stopped the space';

type Standing = {
  readonly place: Place;
  readonly hasAccount: boolean;
  readonly wasKnown: boolean;
  readonly departures: number;
  readonly outBy: string | null;
};

const NEVER_THERE: Standing = {
  place: 'out',
  hasAccount: true,
  wasKnown: false,
  departures: 0,
  outBy: null,
};

function wentOut(before: Standing, save: string): Standing {
  return {
    ...before,
    place: 'out',
    departures: before.departures + 1,
    outBy: save,
  };
}

function after(before: Standing, deed: Deed, save: string): Standing {
  switch (deed) {
    case 'joined':
      return { ...before, place: 'in', wasKnown: true, outBy: null };
    case 'was added':
      return {
        ...before,
        place: before.place === 'out' ? 'listed' : before.place,
        wasKnown: true,
      };
    case 'left':
    case 'was removed':
      return wentOut(before, save);
    case 'deleted the account':
      return {
        ...(before.wasKnown ? wentOut(before, save) : before),
        hasAccount: false,
      };
    case 'stopped the space':
      return before;
  }
}

export type SpaceRecord = {
  readonly placeOf: (person: string) => Place;
  readonly hasAccount: (person: string) => boolean;
  readonly departuresOf: (person: string) => number;
  readonly isMember: (person: string) => boolean;
  readonly members: () => readonly string[];
  readonly stoppedBy: () => string | null;
  readonly shutOutBy: (person: string) => readonly string[] | null;
  readonly note: (save: string, person: string, deed: Deed) => void;
};

export function createSpaceRecord(): SpaceRecord {
  const standings = new Map(PEOPLE.map((person) => [person, NEVER_THERE]));
  const stop: { by: string | null } = { by: null };
  const standingOf = (person: string): Standing =>
    present(standings.get(person), `the standing of ${person}`);
  const isMember = (person: string): boolean =>
    stop.by === null && standingOf(person).place === 'in';
  return {
    placeOf: (person) => standingOf(person).place,
    hasAccount: (person) => standingOf(person).hasAccount,
    departuresOf: (person) => standingOf(person).departures,
    isMember,
    members: () => PEOPLE.filter(isMember),
    stoppedBy: () => stop.by,
    shutOutBy: (person) => {
      if (isMember(person)) return null;
      const { place, outBy } = standingOf(person);
      return [stop.by, place === 'in' ? null : outBy].filter(
        (save) => save !== null
      );
    },
    note: (save, person, deed) => {
      standings.set(person, after(standingOf(person), deed, save));
      if (deed === 'stopped the space' && person === HOST) stop.by = save;
    },
  };
}

export function isKnownOut(
  record: SpaceRecord,
  undelivered: ReadonlySet<string>,
  person: string
): boolean {
  const saves = record.shutOutBy(person);
  return (
    saves !== null &&
    (saves.length === 0 || saves.some((save) => !undelivered.has(save)))
  );
}
