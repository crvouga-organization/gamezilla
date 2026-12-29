import type { Change, Contents, Row } from './database';
import { plain } from './database';
import type { Device } from './people';
import { DEVICE_NAMES } from './people';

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

function appendRowTexts(row: Row, texts: string[]): void {
  for (const value of Object.values(row)) {
    if (
      value === null ||
      value === undefined ||
      typeof value === 'boolean' ||
      value instanceof Date
    )
      continue;
    texts.push(typeof value === 'string' ? value : plain(value));
  }
}

function mentionsAnyMark(
  marks: readonly string[],
  texts: readonly string[]
): boolean {
  for (const text of texts)
    for (const mark of marks) if (text.includes(mark)) return true;
  return false;
}

function namedIn(people: People, texts: readonly string[]): readonly string[] {
  const found: string[] = [];
  for (const [person, marks] of people)
    if (mentionsAnyMark(marks, texts)) found.push(person);
  return found;
}

function textsIn(rows: Rows): readonly string[] {
  const texts: string[] = [];
  for (const row of rows) if (row !== null) appendRowTexts(row, texts);
  return texts;
}

export function peopleNamedIn(people: People, rows: Rows): ReadonlySet<string> {
  return new Set(namedIn(people, textsIn(rows)));
}

const MOST_LINKS = DEVICE_NAMES.length;

function mergeLinked(
  linked: Set<string>,
  together: readonly ReadonlySet<string>[]
): boolean {
  const beforeSize = linked.size;
  for (const named of together) {
    if (linked.isDisjointFrom(named)) continue;
    for (const person of named) linked.add(person);
  }
  return linked.size > beforeSize;
}

export function peopleLinkedWith(
  people: People,
  involved: ReadonlySet<string>,
  changes: readonly Rows[]
): ReadonlySet<string> {
  if (changes.length === 0) return involved;
  const together = changes.map((rows) => peopleNamedIn(people, rows));
  const linked = new Set(involved);
  for (let round = 0; round < MOST_LINKS; round += 1)
    if (!mergeLinked(linked, together)) break;
  return linked;
}

const UNFINISHED: ReadonlySet<unknown> = new Set([
  'accepted',
  'retrying',
  'running',
]);

export const isUnfinished = ({ status }: Row): boolean =>
  UNFINISHED.has(status);

export const leavesWork = (changes: readonly Change[]): boolean =>
  changes.some(({ table, after }) => {
    if (after === null) return false;
    return table === 'sync_engine_operations'
      ? isUnfinished(after)
      : table === 'outbox_deliveries' && after['processed_at'] === null;
  });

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

function rowMentionsAny(row: Row, mentioned: ReadonlySet<string>): boolean {
  for (const value of Object.values(row))
    if (typeof value === 'string' && mentioned.has(value)) return true;
  return false;
}

function peopleConcernedBy(
  people: People,
  before: Contents,
  { person, args }: Asked
): readonly string[] {
  const matches = args.match(IDENTIFIER);
  if (matches === null || matches.length === 0)
    return [person, ...namedIn(people, [args])];
  const mentioned = new Set(matches);
  const texts: string[] = [args];
  for (const [table, stored] of before) {
    if (BOOKKEEPING.test(table)) continue;
    for (const row of stored.values())
      if (rowMentionsAny(row, mentioned)) appendRowTexts(row, texts);
  }
  return [person, ...namedIn(people, texts)];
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
