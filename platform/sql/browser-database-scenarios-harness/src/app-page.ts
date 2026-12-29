import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { Page } from './browser-page';
import type { AppPage, Change, World } from './browser-world';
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

const TABLE = sql`CREATE TABLE IF NOT EXISTS work (place INTEGER PRIMARY KEY AUTOINCREMENT, work INTEGER NOT NULL, part INTEGER NOT NULL CHECK (part >= 0), seen INTEGER)`;
const NO_WORK = sql`DELETE FROM work WHERE place < 0`;
const NEWEST = sql<{
  readonly place: number;
}>`SELECT coalesce(max(place), 0) AS place FROM work`;

export type Plan = {
  readonly kind: WorkKind;
  readonly parts: number;
  readonly how: 'alone' | 'one by one' | 'at once' | 'batch';
  readonly pauseMs: number;
  readonly looksFirst: boolean;
};

async function called<T>(
  { ledger, browser }: World,
  { calls, view }: AppPage,
  what: string,
  answer: () => Promise<T>
): Promise<T> {
  const id = nextTurn(ledger);
  calls.set(id, what);
  view.isClosed = what === CLOSING;
  try {
    return await answer();
  } catch (error: unknown) {
    browser.host.report(error);
    throw error;
  } finally {
    calls.delete(id);
  }
}

async function changing<T>(
  world: World,
  app: AppPage,
  what: string,
  answer: () => Promise<T>
): Promise<T> {
  const change: Change = { page: app.id, doneAt: null };
  world.changes.push(change);
  const done = await called(world, app, what, answer);
  change.doneAt = nextTurn(world.ledger);
  return done;
}

async function look(world: World, app: AppPage): Promise<readonly KeptRow[]> {
  const askedAt = nextTurn(world.ledger);
  const { client } = app.page.app;
  const rows = await called(world, app, 'look', () => client.query(ROWS));
  judgeLook(world, askedAt, rows);
  return rows;
}

async function createTable(world: World, app: AppPage): Promise<void> {
  const { client } = app.page.app;
  await changing(world, app, 'create the table', () => client.run(TABLE));
}

function isTableMissing(error: unknown): boolean {
  return String(error).includes('no such table');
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
    await called(world, app, 'connect', () => client.connect());
    await createTable(world, app);
    return true;
  } catch {
    return false;
  }
}

export async function startApp(world: World, app: AppPage): Promise<void> {
  const { page, announced } = app;
  page.app.client.onChanged(({ origin }) => {
    if (origin !== undefined) announced.heard += 1;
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

async function write(
  { tx, work, plan, pause }: Transaction,
  seen: number | null
): Promise<void> {
  const inserts = insertsOf(work, seen);
  if (plan.how === 'batch' && tx.runBatch !== undefined)
    await tx.runBatch(inserts);
  else if (plan.how === 'one by one')
    await inserts.reduce(
      (before, one) => before.then(() => tx.run(one)).then(pause),
      Promise.resolve()
    );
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
    pauseOn(page, browser.troubles.areOver ? 0 : plan.pauseMs);
  const mode =
    work.kind === 'urgent' ? (['foreground-local-write'] as const) : [];
  await client.transaction(
    async (tx) => {
      const [newest] = plan.looksFirst ? await tx.query(NEWEST) : [];
      if (plan.looksFirst) await pause();
      const writing = write({ tx, work, plan, pause }, newest?.place ?? null);
      const isAllSent = plan.how === 'at once' || plan.how === 'batch';
      if (isAllSent && work.kind !== 'given up') commitEarly(tx);
      await writing;
      if (work.kind === 'given up') throw new Error('The person changed plans');
    },
    ...mode
  );
}

export function startWork(world: World, app: AppPage, plan: Plan): void {
  const { page } = app;
  page.thread.later(() => {
    const { kind, parts } = plan;
    const work = askWork(world.ledger, { page: app.id, kind, parts });
    const done = changing(world, app, kind, async () => {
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

export function startReset(world: World, app: AppPage): void {
  const { client } = app.page.app;
  app.page.thread.later(() => {
    const loss = beginLoss(world.ledger);
    void changing(world, app, 'reset', () => client.resetDatabase())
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
    void called(world, app, CLOSING, () => opened.client.disconnect()).catch(
      () => undefined
    );
  });
}

export function startLeaving(world: World, app: AppPage): void {
  const { client } = app.page.app;
  app.page.thread.later(() => {
    void Promise.allSettled([
      changing(world, app, 'a last transaction', () =>
        client.transaction((tx) => tx.run(NO_WORK))
      ),
      changing(world, app, 'a last save', () => client.run(NO_WORK)),
      called(world, app, CLOSING, () => client.disconnect()),
    ]);
  });
}

export function startClearing(world: World, app: AppPage): void {
  const { page, clearing } = app;
  page.thread.later(() => {
    const loss = beginLoss(world.ledger);
    const isOver = (): void => endLoss(world.ledger, loss, false);
    clearing.push(loss);
    page.thread.onEnd(isOver);
    void called(world, app, 'clear', () => page.app.clearLocalData()).catch(
      isOver
    );
  });
}
