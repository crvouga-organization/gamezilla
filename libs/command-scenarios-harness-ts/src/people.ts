import { isUnfinished } from './commands';
import type { Contents, Row } from './database';
import { plain } from './database';

export const MODERATOR = 'moderator';
export const GUESTS = ['guest', 'visitor'] as const;
export const MEMBERS = ['ada', 'ben', 'cleo', MODERATOR] as const;
export const NOBODY = 'nobody';
export const SECOND_DEVICE = 'ada-tablet';
export const DEVICE_NAMES: readonly string[] = [
  ...MEMBERS,
  SECOND_DEVICE,
  ...GUESTS,
  NOBODY,
];

export type Device = {
  readonly name: string;
  readonly person: string;
  readonly id: string;
  readonly member: string;
  readonly hasAccount: boolean;
};

export type People = ReadonlyMap<string, readonly string[]>;
type Rows = readonly (Row | null)[];

export function peopleAmong(devices: readonly Device[]): People {
  return new Map(
    [...Map.groupBy(devices, ({ person }) => person)].map(([person, owned]) => [
      person,
      [
        `identity-of-${person}`,
        ...owned.flatMap(({ id, member }) => [id, member]),
      ],
    ])
  );
}

function namedIn(people: People, texts: readonly string[]): readonly string[] {
  return [...people].flatMap(([person, marks]) =>
    texts.some((text) => marks.some((mark) => text.includes(mark)))
      ? [person]
      : []
  );
}

const textsIn = (rows: Rows): readonly string[] =>
  rows.flatMap((row) => Object.values(row ?? {}).map(plain));

export function peopleNamedIn(people: People, rows: Rows): ReadonlySet<string> {
  return new Set(namedIn(people, textsIn(rows)));
}

const MOST_LINKS = DEVICE_NAMES.length;

export function peopleLinkedWith(
  people: People,
  involved: ReadonlySet<string>,
  changes: readonly Rows[]
): ReadonlySet<string> {
  const together = changes.map((rows) => peopleNamedIn(people, rows));
  return Array.from({ length: MOST_LINKS }).reduce<ReadonlySet<string>>(
    (linked) =>
      together
        .filter((named) => !linked.isDisjointFrom(named))
        .reduce((all, named) => all.union(named), linked),
    involved
  );
}

function peopleWhoWait(
  people: People,
  contents: Contents,
  now: number
): readonly string[] {
  const rowsOf = (table: string): readonly Row[] => [
    ...(contents.get(table)?.values() ?? []),
  ];
  const isDue = ({ available_at: at }: Row): boolean =>
    typeof at !== 'string' || Date.parse(at) <= now;
  const deliveries = Map.groupBy(
    rowsOf('outbox_deliveries'),
    (row) => row['event_id']
  );
  const isWaiting = (event: Row): boolean =>
    deliveries
      .get(event['id'])
      ?.some((row) => row['processed_at'] === null && isDue(row)) ??
    isDue(event);
  return namedIn(
    people,
    textsIn([
      ...rowsOf('sync_engine_operations').filter(isUnfinished),
      ...rowsOf('outbox_events').filter(isWaiting),
    ])
  );
}

const IDENTIFIER = /[0-9a-z][0-9a-z:-]{5,}/gi;
const BOOKKEEPING = /^(sync_engine|outbox)/;

type Asked = { readonly person: string; readonly args: string };

function peopleConcernedBy(
  people: People,
  before: Contents,
  { person, args }: Asked
): readonly string[] {
  const mentioned = new Set(args.match(IDENTIFIER));
  const isMentioned = (row: Row): boolean =>
    Object.values(row).some(
      (value) => typeof value === 'string' && mentioned.has(value)
    );
  const rows = [...before].flatMap(([table, stored]) =>
    BOOKKEEPING.test(table) ? [] : [...stored.values()].filter(isMentioned)
  );
  return [person, ...namedIn(people, [args, ...textsIn(rows)])];
}

export function peopleInvolved(
  people: People,
  before: Contents,
  asked: readonly Asked[],
  now: number
): ReadonlySet<string> {
  return new Set([
    ...peopleWhoWait(people, before, now),
    ...asked.flatMap((one) => peopleConcernedBy(people, before, one)),
  ]);
}
