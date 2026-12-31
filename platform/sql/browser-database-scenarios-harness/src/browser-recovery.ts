import { openApps } from '@platform/browser-model-harness/browser-tabs';
import { openTab, showTab } from '@platform/browser-model-harness/tab-moves';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import { startLeaving, startWork } from './app-page';
import type { AppPage, World } from './browser-world';
import { disturb, noteTroubles } from './calm';
import { ONE_SAVE } from './work-actions';
import { endLosses } from './work-ledger';

const LONGEST_BUSY_MS = 9_001;
const SLICE_MS = 5_000;
const ANSWER_SLICES = 24;
const SLICES_PER_ABANDONED_TRANSACTION = 2;
const PROBE_SLICES = 12;
const TRIES = 3;
const QUIET_MS = 3_000;
const LOST_SHARED_WORKER_IS_NOTICED_MS = 20_000;
const LEAVING_MS = 12_000;
const WIPE_CHANNELS = 1;

type Probe = ScenarioProbe<World>;

function endTroubles(world: World): void {
  const { browser, tabs } = world;
  const { troubles, files } = browser;
  noteTroubles(world);
  troubles.databaseLoad.calm();
  troubles.sharedLoad.calm();
  troubles.linger = null;
  troubles.areOver = true;
  files.limitTo(null);
  files.disk.calm();
  world.native?.calmDown();
  for (const { at } of tabs) showTab(world, at);
}

async function waitUntil(
  { run }: Probe,
  slices: number,
  isDone: () => boolean
): Promise<boolean> {
  for (let slice = 0; slice < slices; slice += 1) {
    if (isDone()) return true;
    await run.advanceTime(SLICE_MS);
  }
  return isDone();
}

function waitingCalls(world: World): ReadonlyMap<number, string> {
  return new Map(
    openApps(world).flatMap(({ id, calls }) =>
      [...calls].map(([call, { what }]) => [
        call,
        `${what} on page ${String(id)}`,
      ])
    )
  );
}

function abandonedTransactions({ ledger }: World): number {
  return ledger.works.filter(
    ({ kind, outcome }) => kind !== 'save' && outcome !== 'saved'
  ).length;
}

async function everyRequestEnds(probe: Probe): Promise<boolean> {
  const { surface: world } = probe;
  const asked = waitingCalls(world);
  const unanswered = (): readonly string[] =>
    [...waitingCalls(world)].flatMap(([call, what]) =>
      asked.has(call) ? [what] : []
    );
  const isDone = await waitUntil(
    probe,
    ANSWER_SLICES +
      SLICES_PER_ABANDONED_TRANSACTION * abandonedTransactions(world),
    () => unanswered().length === 0
  );
  if (!isDone) breakRule(world.findings, 'answered', unanswered().join(', '));
  return isDone;
}

async function everyTabWorks(probe: Probe): Promise<boolean> {
  const { surface: world } = probe;
  const { ledger, findings } = world;
  const hasSaved = ({ id }: AppPage, since: number): boolean =>
    ledger.works
      .slice(since)
      .some(({ page, outcome }) => page === id && outcome === 'saved');
  const since = ledger.works.length;
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const idle = openApps(world).filter((app) => !hasSaved(app, since));
    for (const app of idle) startWork(world, app, ONE_SAVE);
    await probe.run.advanceTime(1);
    await waitUntil(probe, PROBE_SLICES, () => waitingCalls(world).size === 0);
  }
  const stuck = openApps(world).filter((app) => !hasSaved(app, since));
  if (stuck.length > 0)
    breakRule(
      findings,
      'works',
      stuck.map(({ id }) => `page ${String(id)} cannot save`).join(', ')
    );
  return stuck.length === 0;
}

function judgeViews(world: World): void {
  const kept = JSON.stringify(world.kept().rows);
  for (const { id, view } of openApps(world)) {
    if (view.rows === null || view.isReading || view.isClosed) continue;
    if (JSON.stringify(view.rows) === kept) continue;
    breakRule(
      world.findings,
      'views',
      `page ${String(id)} shows ${view.rows.length} rows, the file has ${world.kept().rows.length}`
    );
  }
}

function leftBy(world: World, { id, page }: AppPage): readonly string[] {
  const { browser } = world;
  const { thread } = page;
  const workers = [...browser.workers.values()].filter(
    (owner) => owner === thread
  );
  const left = {
    timers: thread.timers.active(),
    locks: browser.locks.heldBy(thread).length,
    channels: browser.channels.openedBy(thread).length - WIPE_CHANNELS,
    workers: workers.length,
  };
  return Object.entries(left).flatMap(([what, count]) =>
    count > 0 ? [`${count} ${what} of page ${String(id)}`] : []
  );
}

async function everybodyLeaves({ run, surface: world }: Probe): Promise<void> {
  disturb(world);
  const apps = openApps(world);
  for (const app of apps) startLeaving(world, app);
  await run.advanceTime(LEAVING_MS);
  const left = apps.flatMap((app) => leftBy(world, app));
  if (world.native?.isInTransaction() === true) left.push('a transaction');
  if (left.length > 0)
    breakRule(world.findings, 'left behind', left.join(', '));
}

export async function settleBrowser(probe: Probe): Promise<void> {
  const { run, surface: world } = probe;
  endTroubles(world);
  await run.advanceTime(LONGEST_BUSY_MS);
  if (!(await everyRequestEnds(probe))) return;
  const switchedSharedWorker =
    world.browser.troubles.endedSharedWorkers > 0 ||
    world.sharedWorkers.threads().length > 1;
  await run.advanceTime(
    switchedSharedWorker
      ? QUIET_MS + LOST_SHARED_WORKER_IS_NOTICED_MS
      : QUIET_MS
  );
  if (world.ledger.losses.length === 0) judgeViews(world);
  endLosses(world.ledger);
  const closed = world.tabs.find(({ state }) => state === 'closed');
  if (closed !== undefined) openTab(world, closed.at);
  if (!(await everyTabWorks(probe))) return;
  await run.advanceTime(QUIET_MS);
  judgeViews(world);
  await everybodyLeaves(probe);
}
