import { openApps } from '@platform/browser-model-harness/browser-tabs';
import {
  RESTLESS,
  SPINNING,
} from '@platform/browser-model-harness/browser-workers';
import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import { DATABASE } from './browser-page';
import type { AppPage, World } from './browser-world';
import { judgeWaiting } from './judge-calls';
import type { KeptRow } from './kept-rows';
import { mainFiles } from './kept-rows';
import type { Work } from './work-ledger';
import { fateOf, isAnyLossOpen } from './work-ledger';

function rowsByWork(
  rows: readonly KeptRow[]
): ReadonlyMap<number, readonly KeptRow[]> {
  return Map.groupBy(rows, ({ work }) => work);
}

const named = ({ id, kind, page }: Work): string =>
  `${kind} ${String(id)} of page ${String(page)}`;

function judgeParts(world: World, work: Work, rows: readonly KeptRow[]): void {
  const { findings } = world;
  if (rows.length === 0) return;
  const parts = new Set(rows.map(({ part }) => part));
  if (fateOf(world.ledger, work) === 'never')
    breakRule(findings, 'undone', `${named(work)} left ${rows.length} rows`);
  if (parts.size < rows.length)
    breakRule(findings, 'once', `${named(work)} is there more than once`);
  if (parts.size < work.parts)
    breakRule(
      findings,
      'whole',
      `${named(work)} has ${parts.size} of ${work.parts} parts`
    );
}

function judgeNeighbours(
  { findings }: World,
  work: Work,
  { rows, all }: { rows: readonly KeptRow[]; all: readonly KeptRow[] }
): void {
  const [first] = rows;
  if (first === undefined) return;
  const start = all.indexOf(first);
  const isTogether = rows.every((row, at) => all[start + at] === row);
  if (!isTogether)
    breakRule(findings, 'apart', `other work is inside ${named(work)}`);
  const before = all[start - 1]?.place ?? 0;
  if (first.seen !== null && first.seen !== before)
    breakRule(
      findings,
      'apart',
      `${named(work)} saw place ${first.seen} as the newest, and place ${before} came between`
    );
}

function judgeOrder(world: World, all: readonly KeptRow[]): void {
  const { ledger, findings } = world;
  const placeOf = new Map(all.map(({ work, place }) => [work, place]));
  const placed = ledger.works.flatMap((work) => {
    const place = placeOf.get(work.id);
    return place === undefined || work.outcome !== 'saved'
      ? []
      : [{ work, place }];
  });
  for (const earlier of placed)
    for (const later of placed) {
      const isOvertaking =
        later.work.page === earlier.work.page &&
        later.work.askedAt > earlier.work.askedAt &&
        later.place < earlier.place;
      const isAllowed =
        later.work.kind === 'urgent' && earlier.work.kind === 'transaction';
      if (isOvertaking && !isAllowed)
        breakRule(
          findings,
          'order',
          `${named(later.work)} took effect before ${named(earlier.work)}`
        );
    }
}

function judgeErased(world: World, rows: readonly KeptRow[]): void {
  const { before, ledger, findings } = world;
  const isLossPossible =
    isAnyLossOpen(ledger) ||
    ledger.losses.some(({ until }) => until !== null && until > before.turn);
  if (isLossPossible) return;
  const places = new Set(rows.map(({ place }) => place));
  const erased = before.kept.rows.filter(({ place }) => !places.has(place));
  if (erased.length > 0)
    breakRule(findings, 'erased', `${erased.length} rows are gone`);
}

function judgeKeptWork(world: World, all: readonly KeptRow[]): void {
  const { ledger, findings } = world;
  const byWork = rowsByWork(all);
  for (const work of ledger.works) {
    const rows = byWork.get(work.id) ?? [];
    const fate = fateOf(ledger, work);
    judgeParts(world, work, rows);
    judgeNeighbours(world, work, { rows, all });
    if (fate === 'kept' && rows.length === 0)
      breakRule(findings, 'saved', `${named(work)} is not in the file`);
    if (fate === 'never' && work.outcome === 'saved')
      breakRule(findings, 'saved', `${named(work)} was undone, not saved`);
    if (fate === 'gone' && rows.length > 0)
      breakRule(findings, 'reset', `${named(work)} outlived a reset`);
  }
  judgeOrder(world, all);
}

function judgeOwners({ browser, findings }: World): void {
  const holders = new Set(
    mainFiles(browser.files, DATABASE).flatMap((file) => [...file.holders])
  ).size;
  if (holders > 1)
    breakRule(findings, 'one worker', `${holders} workers have it open`);
}

function judgeLeftPages({ browser, tabs, findings }: World): void {
  const { kind, files, workers } = browser;
  const pagesWithFiles = [...workers].flatMap(([worker, page]) =>
    files.heldBy(worker) > 0 ? [page] : []
  );
  for (const { app, state } of tabs) {
    if (app === null || !app.page.thread.isFrozen()) continue;
    const wasTold = state === 'left' || kind.announcesFreezing;
    if (wasTold && pagesWithFiles.includes(app.page.thread))
      breakRule(
        findings,
        'left page',
        `a worker of page ${String(app.id)} still has the file open`
      );
  }
}

function judgeCode({ browser, findings }: World): void {
  const broken = browser.problems.find((text) =>
    text.startsWith('AssertCrashError')
  );
  if (broken !== undefined) breakRule(findings, 'code', broken);
  const pace = [RESTLESS, SPINNING].find((one) =>
    browser.problems.includes(one)
  );
  if (pace !== undefined) breakRule(findings, 'pace', pace);
}

function judgeCalls(world: World): void {
  for (const app of openApps(world))
    for (const call of app.calls.values()) judgeWaiting(world, app, call);
}

export function judgeWork(world: World): void {
  const { before, ledger } = world;
  const kept = world.kept();
  judgeCalls(world);
  judgeOwners(world);
  judgeLeftPages(world);
  judgeCode(world);
  if (kept.state !== 'unreadable') {
    judgeErased(world, kept.rows);
    judgeKeptWork(world, kept.rows);
  }
  before.kept = kept;
  before.turn = ledger.turn;
}

export function judgeLook(
  world: World,
  askedAt: number,
  rows: readonly KeptRow[]
): void {
  const { ledger, findings } = world;
  const byWork = rowsByWork(rows);
  const isAfterLosses = ledger.losses.every(
    ({ until }) => until !== null && until < askedAt
  );
  for (const work of ledger.works) {
    const seen = byWork.get(work.id) ?? [];
    const isOlder = work.answeredAt !== null && work.answeredAt < askedAt;
    const fate = fateOf(ledger, work);
    judgeParts(world, work, seen);
    if (isOlder && fate === 'kept' && seen.length === 0)
      breakRule(findings, 'look', `a look does not show ${named(work)}`);
    if (isAfterLosses && fate === 'gone' && seen.length > 0)
      breakRule(findings, 'reset', `a look still shows ${named(work)}`);
  }
}

export function judgeEcho(
  { changes, findings }: World,
  { id, announced }: AppPage
): void {
  const { heard, sinceMs } = announced;
  const ofOthers = changes.filter(
    ({ page, doneAtMs }) =>
      page !== id && (doneAtMs === null || doneAtMs >= sinceMs)
  );
  const twice = ofOthers.filter(({ mayComeTwice }) => mayComeTwice).length;
  if (heard > ofOthers.length + twice)
    breakRule(
      findings,
      'echo',
      `page ${String(id)} heard ${heard} changes, and others asked for ${ofOthers.length}, ${twice} of them while the browser was disturbed`
    );
}
