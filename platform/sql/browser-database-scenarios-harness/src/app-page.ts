import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { raw } from '@platform/sql-shared/sql';
import type { Page } from './browser-page';
import type { AppPage, Progress, World } from './browser-world';
import { mayHearAgain, newChange } from './calm';
import { judgeFailure, judgeWaiting, newCall } from './judge-calls';
import { judgeEcho, judgeLook } from './judge-work';
import type { KeptRow } from './kept-rows';
import { ROWS } from './kept-rows';
import type { Work, WorkKind } from './work-ledger';
import {
  answerWork,
  askWork,
  beginLoss,
  endLoss,
  nextTurn,
} from './work-ledger';

const TRY_AGAIN_MS = 1_000;
const MOST_TRIES = 10_000;
const MOST_PARTS = 3;
const CLOSING = 'close the database';
const READS: ReadonlySet<string> = new Set(['look', 'connect', CLOSING]);

const TABLE = sql`CREATE TABLE IF NOT EXISTS work (place INTEGER PRIMARY KEY AUTOINCREMENT, work INTEGER NOT NULL, part INTEGER NOT NULL CHECK (part >= 0), seen INTEGER)`;
const NO_WORK = sql`DELETE FROM work WHERE place < 0`;
const NEWEST = sql<{
  readonly place: number;
}>`SELECT coalesce(max(place), 0) AS place FROM work`;

export type Plan = {
  readonly kind: WorkKind;
  readonly parts: number;
  readonly how:
    | 'alone'
    | 'one by one'
    | 'at once'
    | 'batch'
    | 'second try'
    | 'unheard';
  readonly pauseMs: number;
  readonly looksFirst: boolean;
};

type Asking = {
  readonly what: string;
  readonly mayFail?: (error: unknown) => boolean;
  readonly progress?: () => Progress;
};

const never = (): boolean => false;
const always = (): boolean => true;

function isTableMissing(error: unknown): boolean {
  return String(error).includes('no such table');
}

const whileTableIsMissing = ({ view }: AppPage): ((e: unknown) => boolean) =>
  view.isReady ? never : isTableMissing;

async function called<T>(
  world: World,
  app: AppPage,
  { what, mayFail = never, progress = () => 'asked' }: Asking,
  answer: () => Promise<T>
): Promise<T> {
  const { ledger, browser } = world;
  const id = nextTurn(ledger);
  const call = newCall(world, { what, progress });
  app.calls.set(id, call);
  app.view.isClosed = what === CLOSING;
  try {
    return await answer();
  } catch (error: unknown) {
    browser.host.report(error);
    if (!mayFail(error)) judgeFailure(world, app, call, error);
    throw error;
  } finally {
    judgeWaiting(world, app, call);
    app.calls.delete(id);
  }
}

async function changing<T>(
  world: World,
  app: AppPage,
  asking: Asking,
  answer: () => Promise<T>
): Promise<T> {
  const change = newChange(world, app.id);
  const done = await called(world, app, asking, answer);
  change.doneAtMs = world.session.ports.clock.now();
  return done;
}

async function look(world: World, app: AppPage): Promise<readonly KeptRow[]> {
  const askedAt = nextTurn(world.ledger);
  const { client } = app.page.app;
  const asking = { what: 'look', mayFail: whileTableIsMissing(app) };
  const rows = await called(world, app, asking, () => client.query(ROWS));
  judgeLook(world, askedAt, rows);
  return rows;
}

async function createTable(world: World, app: AppPage): Promise<void> {
  const { client } = app.page.app;
  const asking: Asking = { what: 'create the table', progress: () => 'begun' };
  await changing(world, app, asking, () => client.run(TABLE));
  app.view.isReady = true;
}

async function readView(world: World, app: AppPage): Promise<boolean> {
  try {
    app.view.rows = await look(world, app);
    return true;
  } catch (error: unknown) {
    if (!isTableMissing(error)) return false;
    return createTable(world, app).then(
      () => false,
      () => false
    );
  }
}

function pauseOn({ thread }: Page, ms: number): Promise<void> {
  return new Promise((resolve) => {
    thread.timers.setTimeout(resolve, ms);
  });
}

async function readUntilCurrent(world: World, app: AppPage): Promise<void> {
  const { view, page } = app;
  const isCurrent = (): boolean => !view.isStale;
  for (let tries = 0; tries < MOST_TRIES; tries += 1) {
    view.isStale = false;
    const isDone = await readView(world, app);
    if (isDone && isCurrent()) break;
    await pauseOn(page, isDone ? 0 : TRY_AGAIN_MS);
  }
  view.isReading = false;
}

function refresh(world: World, app: AppPage): void {
  const { view } = app;
  view.isStale = true;
  if (view.isReading) return;
  view.isReading = true;
  void readUntilCurrent(world, app);
}

async function connectApp(world: World, app: AppPage): Promise<boolean> {
  const { client } = app.page.app;
  try {
    await called(world, app, { what: 'connect' }, () => client.connect());
    await createTable(world, app);
    return true;
  } catch {
    return false;
  }
}

export async function startApp(world: World, app: AppPage): Promise<void> {
  const { page, announced } = app;
  page.app.client.onChanged(({ origin }) => {
    if (origin === undefined) mayHearAgain(world);
    else announced.heard += 1;
    judgeEcho(world, app);
    refresh(world, app);
  });
  for (let tries = 0; tries < MOST_TRIES; tries += 1) {
    if (await connectApp(world, app)) break;
    await pauseOn(page, TRY_AGAIN_MS);
  }
  refresh(world, app);
}

function insert(work: Work, part: number, seen: number | null) {
  return sql`INSERT INTO work (work, part, seen) VALUES (${work.id}, ${part}, ${seen})`;
}

function insertsOf(work: Work, seen: number | null) {
  const { parts } = work;
  assert.inRange(parts, 1, MOST_PARTS, 'a transaction has a few parts');
  return Array.from({ length: parts }, (_, part) => {
    const isLast = part === parts - 1;
    const breaks = work.kind === 'broken' && isLast;
    return insert(work, breaks ? -1 : part, part === 0 ? seen : null);
  });
}

type Transaction = {
  readonly tx: SqlClient;
  readonly work: Work;
  readonly plan: Plan;
  readonly pause: () => Promise<void>;
};

async function goBack({ tx, work }: Transaction): Promise<void> {
  await tx.run(raw('SAVEPOINT first_try'));
  await tx.run(insert(work, 0, null));
  await tx.run(insert(work, -1, null)).catch(() => undefined);
  await tx.run(raw('ROLLBACK TO SAVEPOINT first_try'));
  await tx.run(raw('RELEASE SAVEPOINT first_try'));
}

async function write(
  transaction: Transaction,
  seen: number | null
): Promise<void> {
  const { tx, work, plan, pause } = transaction;
  const inserts = insertsOf(work, seen);
  if (plan.how === 'second try') await goBack(transaction);
  if (plan.how === 'batch' && tx.runBatch !== undefined)
    await tx.runBatch(inserts);
  else if (plan.how === 'one by one')
    await inserts.reduce(
      (before, one) => before.then(() => tx.run(one)).then(pause),
      Promise.resolve()
    );
  else if (plan.how === 'unheard')
    await Promise.allSettled(inserts.map((one) => tx.run(one)));
  else await Promise.all(inserts.map((one) => tx.run(one)));
}

async function transact(
  { browser }: World,
  { page }: AppPage,
  work: Work,
  plan: Plan
): Promise<void> {
  const { client, commitEarly } = page.app;
  const pause = (): Promise<void> =>
    new Promise((resolve) => {
      page.thread.later(resolve, browser.troubles.areOver ? 0 : plan.pauseMs);
    });
  const mode =
    work.kind === 'urgent' ? (['foreground-local-write'] as const) : [];
  await client.transaction(
    async (tx) => {
      const [newest] = plan.looksFirst ? await tx.query(NEWEST) : [];
      if (plan.looksFirst) await pause();
      const writing = write({ tx, work, plan, pause }, newest?.place ?? null);
      const isAllSent = plan.how === 'at once' || plan.how === 'batch';
      if (isAllSent && work.kind !== 'given up') {
        commitEarly(tx);
        work.isCommitAsked = true;
      }
      await writing;
      if (work.kind === 'given up') throw new Error('The person changed plans');
      work.isCommitAsked = true;
    },
    ...mode
  );
}

const isBesideOthers = ({ calls }: AppPage): boolean =>
  [...calls.values()].filter(({ what }) => !READS.has(what)).length > 1;

function progressOf({ begun }: World, app: AppPage, work: Work): Progress {
  if (begun.has(work.id)) return 'begun';
  if (work.kind === 'save') return 'sent';
  if (!work.isCommitAsked) return 'asked';
  const mayNotGoAgain = work.kind === 'urgent' && isBesideOthers(app);
  return mayNotGoAgain ? 'begun' : 'sent';
}

export function startWork(world: World, app: AppPage, plan: Plan): void {
  const { page } = app;
  page.thread.later(() => {
    const { kind, parts } = plan;
    const work = askWork(world.ledger, { page: app.id, kind, parts });
    const leavesNothing = kind === 'given up' || kind === 'broken';
    const asking = {
      what: kind,
      mayFail: leavesNothing ? always : whileTableIsMissing(app),
      progress: () => progressOf(world, app, work),
    };
    const done = changing(world, app, asking, async () => {
      if (plan.how === 'alone')
        await page.app.client.run(insert(work, 0, null));
      else await transact(world, app, work, plan);
    });
    void done
      .then(
        () => answerWork(world.ledger, work, 'saved'),
        () => answerWork(world.ledger, work, 'failed')
      )
      .then(() => refresh(world, app));
  });
}

export function startLook(world: World, app: AppPage): void {
  app.page.thread.later(() => {
    void look(world, app).catch(() => undefined);
  });
}

function afterPage(
  { native }: World,
  { page }: AppPage,
  isOver: () => void
): void {
  page.thread.onEnd(() => {
    if (native === null) isOver();
    else native.whenDone(isOver);
  });
}

export function startReset(world: World, app: AppPage): void {
  const { client } = app.page.app;
  app.page.thread.later(() => {
    const loss = beginLoss(world.ledger);
    if (world.native !== null)
      afterPage(world, app, () => endLoss(world.ledger, loss, false));
    void changing(world, app, { what: 'reset' }, () => client.resetDatabase())
      .then(() => {
        endLoss(world.ledger, loss, true);
        return createTable(world, app);
      })
      .catch(() => undefined)
      .then(() => refresh(world, app));
  });
}

export function startClosing(world: World, app: AppPage): void {
  const { thread, app: opened } = app.page;
  thread.later(() => {
    const asking = { what: CLOSING };
    void called(world, app, asking, () => opened.client.disconnect()).catch(
      () => undefined
    );
  });
}

export function startLeaving(world: World, app: AppPage): void {
  const { client } = app.page.app;
  app.page.thread.later(() => {
    void Promise.allSettled([
      changing(
        world,
        app,
        { what: 'a last transaction', mayFail: always },
        () => client.transaction((tx) => tx.run(NO_WORK))
      ),
      changing(world, app, { what: 'a last save', mayFail: always }, () =>
        client.run(NO_WORK)
      ),
      called(world, app, { what: CLOSING }, () => client.disconnect()),
    ]);
  });
}

export function startClearing(world: World, app: AppPage): void {
  const { page, clearing } = app;
  page.thread.later(() => {
    const loss = beginLoss(world.ledger);
    const isOver = (): void => endLoss(world.ledger, loss, false);
    clearing.push(loss);
    afterPage(world, app, isOver);
    const asking = { what: 'clear' };
    void called(world, app, asking, () => page.app.clearLocalData()).catch(
      isOver
    );
  });
}
