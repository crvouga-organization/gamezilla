import { createHash } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { PRUNE_EVERY_MINUTES } from '@product/app-root-server/scheduled-outbox-round';
import type { Change, Contents, Table, Trace } from './database';
import { changesBetween, NO_TROUBLE, plain, write } from './database';
import type { Reaction } from './moments';
import type { Verdict, Verdicts } from './product-server';
import { verdictsIn } from './product-server';
import type { PlaceImage, Setting, Snapshot, Stage } from './stage';
import { elsewhere, nowOn, onStage, snapshotOf } from './stage';
import { tableOfFiles, tableOfRooms } from './surroundings';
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

type Circumstances = {
  readonly isDisturbed: boolean;
  readonly catchesUp: boolean;
};

type Course = Circumstances & {
  readonly found: Ran;
  readonly image: PlaceImage;
  readonly orders: readonly (readonly Delivery[])[];
  readonly tookMs: number;
  readonly judgesRooms: boolean;
};

export function finishesOwnOldWork(
  reactions: readonly Reaction[],
  changes: readonly Change[],
  before: Contents
): boolean {
  const events = before.get('outbox_events');
  const sent = reactions.flatMap(({ delivery }) =>
    delivery.envelopes.map(({ id }) => id)
  );
  return changes.some(({ table, before: old }) => {
    if (table !== 'outbox_deliveries' || old?.['processed_at'] !== null)
      return false;
    const cause = events?.get(String(old['event_id']))?.['causation_id'];
    return sent.some((id) => String(cause).includes(id));
  });
}

const RETENTION_CADENCE_MS = PRUNE_EVERY_MINUTES * 60_000;

function advanceToNextRetentionMinute(stage: Stage): Promise<void> {
  return stage.session.advanceTime(
    RETENTION_CADENCE_MS - (nowOn(stage) % RETENTION_CADENCE_MS)
  );
}

async function runARound(world: World, stage: Stage): Promise<void> {
  await onStage(world, { stage, trouble: NO_TROUBLE }, (service) =>
    service.background()
  );
}

async function catchUp(world: World, stage: Stage): Promise<void> {
  for (const passes of CATCHES_UP_AFTER_MS) {
    await stage.session.advanceTime(passes);
    await runARound(world, stage);
  }
  await advanceToNextRetentionMinute(stage);
  await runARound(world, stage);
}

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

async function runTheNextRound(
  world: World,
  stage: Stage,
  atMs: number
): Promise<void> {
  await stage.session.advanceTime(Math.max(0, atMs - nowOn(stage)));
  await freeDrainRoundHeldByStoppedRound(stage);
  await runARound(world, stage);
}

function linesAfter(
  world: World,
  { before, startMs, known }: Start,
  image: PlaceImage,
  work: (stage: Stage) => Promise<void>
): Promise<readonly Line[]> {
  const { contents } = world.memory;
  return elsewhere(
    world,
    { image, startMs: nowOn(world.stage) },
    async (stage) => {
      await work(stage);
      const after = snapshotOf(stage.place, contents);
      return linesOf({ before, after, startMs, known });
    }
  );
}

export const afterCatchingUp = (
  world: World,
  start: Start,
  image: PlaceImage
): Promise<readonly Line[]> =>
  linesAfter(world, start, image, (stage) => catchUp(world, stage));

const CLAIMS_DELIVERIES = /^\s*UPDATE outbox_deliveries\s+SET claimed_until/;
const CLAIMS_ANY_FOLLOW_UP =
  /^\s*UPDATE (?:outbox_deliveries\s+SET claimed_until|sync_engine_operations\s+SET status = \?, lease_owner)/;

type FollowUps = {
  readonly withheld: RegExp | null;
  readonly needsARound: boolean;
  readonly isTried: (saves: number, circumstances: Circumstances) => boolean;
};

const FOLLOW_UPS: Readonly<Record<string, FollowUps>> = {
  'after each one': { withheld: null, needsARound: false, isTried: () => true },
  'after the last one': {
    withheld: CLAIMS_DELIVERIES,
    needsARound: true,
    isTried: (saves) => saves !== 1,
  },
  'in later rounds': {
    withheld: CLAIMS_ANY_FOLLOW_UP,
    needsARound: false,
    isTried: (saves, { isDisturbed, catchesUp }) =>
      saves > 0 && isDisturbed && catchesUp,
  },
};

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

function withholding({ point, parts }: Setting, claims: RegExp): Setting {
  return {
    point,
    parts: {
      ...parts,
      connection: (client) =>
        withoutFollowUps(parts.connection(client), claims),
    },
  };
}

function runInTurn(
  world: World,
  { image, before, startMs, known }: Start,
  {
    deliveries,
    catchesUp,
    followUps,
    roundAtMs,
    gapMs,
  }: {
    readonly deliveries: readonly Delivery[];
    readonly catchesUp: boolean;
    readonly followUps: FollowUps;
    readonly roundAtMs: number;
    readonly gapMs: number;
  }
): Promise<Ran> {
  const { withheld, needsARound } = followUps;
  const setting = withheld === null ? world : withholding(world, withheld);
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
    if (needsARound) await runTheNextRound(world, stage, roundAtMs);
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
  { found, image, orders, tookMs, judgesRooms, ...circumstances }: Course
): Promise<readonly Trace[]> {
  const { catchesUp } = circumstances;
  const tolerated =
    tookMs + (catchesUp ? TOLERATED_AFTER_A_DELAY_MS : TOLERATED_MS);
  const judged = (lines: readonly Line[]): readonly Line[] =>
    judgesRooms ? lines : lines.filter(({ table }) => table !== ROOMS);
  const mostSaves = Math.max(...orders.map(({ length }) => length));
  const roundAtMs = start.startMs + tookMs + mostSaves * BETWEEN_SAVES_MS;
  const seenAfter = async (followUps: FollowUps): Promise<readonly Line[]> =>
    followUps.needsARound && !catchesUp
      ? linesAfter(world, start, image, (stage) =>
          runTheNextRound(world, stage, roundAtMs)
        )
      : found.lines;
  let closest: readonly Trace[] | null = null;
  for (const followUps of Object.values(FOLLOW_UPS)) {
    const courses = orders
      .filter(({ length }) => followUps.isTried(length, circumstances))
      .flatMap((deliveries) =>
        [BETWEEN_SAVES_MS, 0].map((gapMs) => ({ deliveries, gapMs }))
      );
    if (courses.length === 0) continue;
    const seen = await seenAfter(followUps);
    for (const course of courses) {
      const expected = await runInTurn(world, start, {
        ...course,
        catchesUp,
        followUps,
        roundAtMs,
      });
      const differences = [
        ...differentAnswers(found.answers, expected.answers),
        ...differencesBetween(judged(seen), judged(expected.lines), tolerated),
      ];
      if (differences.length === 0) return [];
      if (closest === null || differences.length < closest.length)
        closest = differences;
    }
  }
  return closest ?? [];
}
