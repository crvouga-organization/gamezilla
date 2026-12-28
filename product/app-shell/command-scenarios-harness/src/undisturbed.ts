import { createHash } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { PRUNE_EVERY_MINUTES } from '@product/app-root-server/scheduled-outbox-round';
import type { Change, Table, Trace } from './database';
import { changesBetween, NO_TROUBLE, plain, write } from './database';
import type { Verdict, Verdicts } from './product-server';
import { verdictsIn } from './product-server';
import type { PlaceImage, Snapshot, Stage } from './stage';
import { elsewhere, onStage, snapshotOf } from './stage';
import type { Files, Room, RoomImage } from './surroundings';
import type { Delivery, World } from './world';
import { requestFor } from './world';

type Comparison = {
  readonly before: Snapshot;
  readonly after: Snapshot;
  readonly startMs: number;
  readonly known: readonly string[];
};

type Line = {
  readonly table: string;
  readonly head: string;
  readonly columns: readonly string[];
  readonly times: readonly number[];
};

const OWN_BUSINESS_OF_THE_SERVER =
  /^(sync_engine_(?!operations$)|outbox_(deliveries|drain_rounds|subscriptions)$|client_config$|billing_reconciliation_progress$)/;
const OWN_COLUMNS_OF_THE_SERVER: ReadonlySet<string> = new Set([
  'attempts',
  'causation_id',
  'claimed_until',
  'last_error',
  'lease_owner',
  'lease_until',
  'origin_traceparent',
  'sync_engine_operations.action',
  'sync_engine_operations.reason',
]);

const isOwnColumn = (table: string, column: string): boolean =>
  OWN_COLUMNS_OF_THE_SERVER.has(column) ||
  OWN_COLUMNS_OF_THE_SERVER.has(`${table}.${column}`);
const idIn = (id: string): string => id.replace(TIME, TIME_MARK);
const PERIODIC_EVENT = /^recurring:|:retry:\d+$/;
const ID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32,}/gi;
const TIME =
  /\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00(?::?00)?)?|\b1[67]\d{11}\b|(?<=(?:_ms|Ms)(?:=|"\s*:\s*))\d+/g;
const TIME_MARK = '‹time›';
const LABEL_ROUNDS = 3;
const LABEL_LENGTH = 8;

function sinceStart(time: string, startMs: number): number {
  if (/^\d{1,12}$/.test(time)) return Number(time);
  const moment = /^\d+$/.test(time)
    ? Number(time)
    : Date.parse(time.replace(' ', 'T').replace(/\+00(?::?00)?$/, 'Z'));
  return moment - startMs;
}

function respaced(
  text: string,
  within: (value: unknown) => unknown = (value) => value
): string {
  if (!/^[[{]/.test(text)) return text;
  try {
    return JSON.stringify(JSON.parse(text, (_, value) => within(value)));
  } catch {
    return text;
  }
}

const withPlainSpacing = (text: string): string =>
  respaced(text, (value) =>
    typeof value === 'string' ? respaced(value) : value
  );

function lineFor(change: Change, startMs: number): Line {
  const { table, before, after } = change;
  const id = idIn(change.id);
  if (after === null)
    return { table, head: `${table} ${id} is removed`, columns: [], times: [] };
  const times: number[] = [];
  const columns = Object.entries(after).flatMap(([column, value]) => {
    const now = withPlainSpacing(plain(value));
    const isKept =
      before !== null && withPlainSpacing(plain(before[column])) === now;
    if (isKept || isOwnColumn(table, column)) return [];
    const text = `${column}=${column === 'id' ? idIn(now) : now}`;
    return [
      text.replace(TIME, (time) => {
        times.push(sinceStart(time, startMs));
        return TIME_MARK;
      }),
    ];
  });
  const kind = before === null ? 'is new' : 'is changed';
  return { table, head: `${table} ${id} ${kind}`, columns, times };
}

const idsByTable = new WeakMap<Table, ReadonlySet<string>>();

function idsOf(table: Table): ReadonlySet<string> {
  const found = idsByTable.get(table);
  if (found !== undefined) return found;
  const ids = new Set(
    [...table.values()].flatMap((row) =>
      Object.values(row).flatMap((value) => plain(value).match(ID) ?? [])
    )
  );
  idsByTable.set(table, ids);
  return ids;
}

const textOfLine = ({ head, columns }: Line): string =>
  `${head}: ${columns.join(', ')}`;

function relabelled(
  lines: readonly Line[],
  isKnown: (id: string) => boolean
): readonly Line[] {
  const drafts = lines.map(textOfLine).map((text) => ({
    text,
    made: [...new Set(text.match(ID))].filter((id) => !isKnown(id)),
  }));
  let labels: ReadonlyMap<string, string> = new Map();
  const written = (text: string, own: string | null): string =>
    text.replace(ID, (id) => {
      if (id === own) return '«this»';
      return isKnown(id) ? id : (labels.get(id) ?? '«new»');
    });
  for (let round = 0; round < LABEL_ROUNDS; round += 1) {
    const places = Map.groupBy(
      drafts.flatMap(({ text, made }) =>
        made.map((id) => ({ id, place: written(text, id) }))
      ),
      ({ id }) => id
    );
    labels = new Map(
      [...places].map(([id, found]) => {
        const text = found
          .map(({ place }) => place)
          .sort()
          .join('\n');
        const digest = createHash('sha256').update(text).digest('hex');
        return [id, `«${digest.slice(0, LABEL_LENGTH)}»`];
      })
    );
  }
  return lines.map((line) => ({
    ...line,
    head: written(line.head, null),
    columns: line.columns.map((column) => written(column, null)),
  }));
}

export const NEWEST_ONE_IS_THE_STATE: ReadonlySet<string> = new Set([
  'chess-match/game-changed',
]);

const NOTED_ANEW_AT_EVERY_START = 'joinedAt';

const lastingPartOf = (state: unknown): string =>
  JSON.stringify(state, (key, value) =>
    key === NOTED_ANEW_AT_EVERY_START ? undefined : value
  );

function partsOf({
  state,
  entries,
}: Room): readonly (readonly [string, unknown])[] {
  const events = Map.groupBy(
    entries.filter(({ event }) => !NEWEST_ONE_IS_THE_STATE.has(event.type)),
    ({ event }) => event.type
  );
  return [
    ...Object.entries(state).map(
      ([key, value]) => [key, lastingPartOf(value)] as const
    ),
    ...[...events].map(
      ([type, sent]) =>
        [
          type,
          sent.map(({ actor, event, ts }) => [actor, event.payload, ts]),
        ] as const
    ),
  ];
}

function tableOfRooms(rooms: RoomImage): Table {
  return new Map(
    [...rooms]
      .filter(([, { entries }]) => entries.length > 0)
      .flatMap(([topic, room]) =>
        partsOf(room).map(([part, value]) => ({
          id: `${topic} ${part}`,
          value,
        }))
      )
      .map((row) => [row.id, row])
  );
}

function tableOfFiles(files: Files): Table {
  return new Map(
    [...files].map(([id, { bytes, contentType }]) => [
      id,
      { id, contentType, text: new TextDecoder().decode(bytes) },
    ])
  );
}

const ROOMS = 'rooms';

function changesOf(before: Snapshot, after: Snapshot): readonly Change[] {
  const own = changesBetween(before.contents, after.contents).filter(
    ({ table, id }) =>
      !OWN_BUSINESS_OF_THE_SERVER.test(table) &&
      !(table === 'outbox_events' && PERIODIC_EVENT.test(id))
  );
  const around = changesBetween(
    new Map([
      [ROOMS, tableOfRooms(before.rooms)],
      ['files', tableOfFiles(before.files)],
    ]),
    new Map([
      [ROOMS, tableOfRooms(after.rooms)],
      ['files', tableOfFiles(after.files)],
    ])
  );
  return [...own, ...around];
}

export function linesOf({
  before,
  after,
  startMs,
  known,
}: Comparison): readonly Line[] {
  const lines = changesOf(before, after).map((change) =>
    lineFor(change, startMs)
  );
  const given = new Set(known.flatMap((text) => text.match(ID) ?? []));
  const tables = [...before.contents.values()];
  return relabelled(
    lines,
    (id) => given.has(id) || tables.some((table) => idsOf(table).has(id))
  );
}

function isSame(one: Line, other: Line, toleranceMs: number): boolean {
  return (
    textOfLine(one) === textOfLine(other) &&
    one.times.every(
      (time, index) =>
        Math.abs(time - (other.times[index] ?? Number.NaN)) <= toleranceMs
    )
  );
}

function withTimes({ columns, times }: Line): readonly string[] {
  const left = [...times];
  return columns.map((column) =>
    column.replaceAll(TIME_MARK, () => `+${String(left.shift())}ms`)
  );
}

function describePair(expected: Line, found: Line): string {
  const wanted = withTimes(expected);
  const given = withTimes(found);
  const only = (own: readonly string[], other: readonly string[]): string =>
    own.filter((column) => !other.includes(column)).join(', ');
  return `${found.head} with ${only(given, wanted)} instead of ${only(wanted, given)}`;
}

function twinOf(line: Line, among: readonly Line[]): Line | null {
  const sharedWith = (other: Line): number =>
    other.columns.filter((column) => line.columns.includes(column)).length;
  return among
    .filter(({ table }) => table === line.table)
    .reduce<Line | null>(
      (best, other) =>
        best === null || sharedWith(other) > sharedWith(best) ? other : best,
      null
    );
}

function differencesBetween(
  found: readonly Line[],
  expected: readonly Line[],
  toleranceMs: number
): readonly Trace[] {
  const extra = [...found];
  const missing = expected.filter((line) => {
    const index = extra.findIndex((other) => isSame(line, other, toleranceMs));
    if (index >= 0) extra.splice(index, 1);
    return index < 0;
  });
  const wrong = missing.map((line) => {
    const { table: place } = line;
    const twin = twinOf(line, extra);
    if (twin === null) return { place, text: `missing: ${textOfLine(line)}` };
    extra.splice(extra.indexOf(twin), 1);
    return { place, text: describePair(line, twin) };
  });
  return [
    ...wrong,
    ...extra.map((line) => ({
      place: line.table,
      text: `not expected: ${textOfLine(line)}`,
    })),
  ];
}

const CATCHES_UP_AFTER_MS = [30_000, 65_000, 5.5 * 60_000, 60_000] as const;
const TOLERATED_MS = 3_000;
export const BETWEEN_SAVES_MS = 1;
const TOLERATED_AFTER_A_DELAY_MS = 10 * 60_000;

export type Ran = {
  readonly lines: readonly Line[];
  readonly answers: readonly (readonly [string, Verdict])[];
};

export type Start = {
  readonly image: PlaceImage;
  readonly before: Snapshot;
  readonly startMs: number;
  readonly known: readonly string[];
};

type Course = {
  readonly found: Ran;
  readonly orders: readonly (readonly Delivery[])[];
  readonly catchesUp: boolean;
  readonly tookMs: number;
  readonly judgesRooms: boolean;
};

const RETENTION_CADENCE_MS = PRUNE_EVERY_MINUTES * 60_000;

function advanceToNextRetentionMinute(stage: Stage): Promise<void> {
  const nowMs = stage.session.ports.clock.now();
  return stage.session.advanceTime(
    RETENTION_CADENCE_MS - (nowMs % RETENTION_CADENCE_MS)
  );
}

async function catchUp(world: World, stage: Stage): Promise<void> {
  const runsARound = async (): Promise<void> => {
    await onStage(world, { stage, trouble: NO_TROUBLE }, (service) =>
      service.background()
    );
  };
  for (const passes of CATCHES_UP_AFTER_MS) {
    await stage.session.advanceTime(passes);
    await runsARound();
  }
  await advanceToNextRetentionMinute(stage);
  await runsARound();
}

export function afterCatchingUp(
  world: World,
  { before, startMs, known }: Start,
  image: PlaceImage
): Promise<readonly Line[]> {
  const { contents } = world.memory;
  const { session } = world.stage;
  return elsewhere(
    world,
    { image, startMs: session.ports.clock.now() },
    async (stage) => {
      await catchUp(world, stage);
      const after = snapshotOf(stage.place, contents);
      return linesOf({ before, after, startMs, known });
    }
  );
}

const CLAIMS_DELIVERIES = /^\s*UPDATE outbox_deliveries\s+SET claimed_until/;
const CLAIMS_ANY_FOLLOW_UP =
  /^\s*UPDATE (?:outbox_deliveries\s+SET claimed_until|sync_engine_operations\s+SET status = \?, lease_owner)/;

const claimingNone = (inner: SqlClient, claims: RegExp): SqlClient => ({
  connect: () => inner.connect(),
  disconnect: () => inner.disconnect(),
  prepare: (query) => inner.prepare(query),
  run: (query) => inner.run(query),
  query: (query) =>
    claims.test(query.strings.join('?'))
      ? Promise.resolve([])
      : inner.query(query),
  transaction: (work, mode) => inner.transaction(work, mode),
});

const withoutFollowUps = (client: SqlClient, claims: RegExp): SqlClient => ({
  ...claimingNone(client, claims),
  transaction: (work, mode) =>
    client.transaction((tx) => work(claimingNone(tx, claims)), mode),
});

type FollowUps = {
  readonly come: 'after each one' | 'after the last one' | 'in the next rounds';
  readonly withheld: RegExp | null;
  readonly isTried: (saves: number, catchesUp: boolean) => boolean;
};

const FOLLOW_UPS: readonly FollowUps[] = [
  { come: 'after each one', withheld: null, isTried: () => true },
  {
    come: 'after the last one',
    withheld: CLAIMS_DELIVERIES,
    isTried: (saves) => saves !== 1,
  },
  {
    come: 'in the next rounds',
    withheld: CLAIMS_ANY_FOLLOW_UP,
    isTried: (saves, catchesUp) => saves > 0 && catchesUp,
  },
];

function freeDrainRoundHeldByStoppedRound({
  place,
  session,
}: Stage): Promise<void> {
  const nowIso = new Date(session.ports.clock.now()).toISOString();
  return write(
    place.database,
    sql`UPDATE outbox_drain_rounds SET held_until = ${nowIso} WHERE id = 'scheduled'`
  );
}

function runInTurn(
  world: World,
  { image, before, startMs, known }: Start,
  {
    deliveries,
    catchesUp,
    followUps: { come, withheld },
    gapMs,
  }: {
    readonly deliveries: readonly Delivery[];
    readonly catchesUp: boolean;
    readonly followUps: FollowUps;
    readonly gapMs: number;
  }
): Promise<Ran> {
  const { point, parts } = world;
  const setting =
    withheld === null
      ? world
      : {
          point,
          parts: {
            ...parts,
            connection: (client: SqlClient) =>
              withoutFollowUps(parts.connection(client), withheld),
          },
        };
  return elsewhere(world, { image, startMs }, async (stage) => {
    const verdicts: Verdicts[] = [];
    for (const delivery of deliveries) {
      const { value } = await onStage(
        setting,
        { stage, trouble: NO_TROUBLE },
        (service) => service.ask(requestFor(world, delivery))
      );
      verdicts.push(verdictsIn(present(value, 'an answer')));
      await stage.session.advanceTime(gapMs);
    }
    if (come === 'after the last one') {
      await freeDrainRoundHeldByStoppedRound(stage);
      await onStage(world, { stage, trouble: NO_TROUBLE }, (service) =>
        service.background()
      );
    }
    if (catchesUp) await catchUp(world, stage);
    const after = snapshotOf(stage.place, before.contents);
    return {
      lines: linesOf({ before, after, startMs, known }),
      answers: verdicts.flatMap((given) => [...given]),
    };
  });
}

function differentAnswers(
  found: Ran['answers'],
  expected: Ran['answers']
): readonly Trace[] {
  return expected.flatMap(([id, { status, code }]) => {
    const given = found.filter(([other]) => other === id);
    const isSame =
      given.length > 0 &&
      given.every(([, one]) => one.status === status && one.code === code);
    if (isSame) return [];
    const told = given.map(([, one]) => `${one.status} ${String(one.code)}`);
    const text = `answered ${told.join(' and ')} instead of ${status} ${String(code)}`;
    return [{ place: text, text }];
  });
}

export const ranOutOfTime = ({ lines }: Ran): boolean =>
  lines.some(({ columns }) => columns.includes('error_code=OPERATION_EXPIRED'));

export async function unlikeEveryOrder(
  world: World,
  start: Start,
  { found, orders, catchesUp, tookMs, judgesRooms }: Course
): Promise<readonly Trace[]> {
  const tolerated =
    tookMs + (catchesUp ? TOLERATED_AFTER_A_DELAY_MS : TOLERATED_MS);
  const judged = ({ lines }: Ran): readonly Line[] =>
    judgesRooms ? lines : lines.filter(({ table }) => table !== ROOMS);
  let closest: readonly Trace[] | null = null;
  const courses = FOLLOW_UPS.flatMap((followUps) =>
    orders
      .filter(({ length }) => followUps.isTried(length, catchesUp))
      .map((deliveries) => ({ deliveries, catchesUp, followUps }))
  );
  for (const course of courses) {
    for (const gapMs of [BETWEEN_SAVES_MS, 0]) {
      const expected = await runInTurn(world, start, { ...course, gapMs });
      const differences = [
        ...differentAnswers(found.answers, expected.answers),
        ...differencesBetween(judged(found), judged(expected), tolerated),
      ];
      if (differences.length === 0) return [];
      if (closest === null || differences.length < closest.length)
        closest = differences;
    }
  }
  return closest ?? [];
}
