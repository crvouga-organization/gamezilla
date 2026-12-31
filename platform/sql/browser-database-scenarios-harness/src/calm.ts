import { noteMove } from '@platform/browser-model-harness/browser';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { Change, World } from './browser-world';

export const RECOVERS_WITHIN_MS = 60_000;
const HOPS_OF_AN_ANNOUNCEMENT = 2;

const now = ({ session }: World): number => session.ports.clock.now();

function isTroubled({ browser, tabs, native }: World): boolean {
  const { troubles, files } = browser;
  return (
    troubles.linger !== null ||
    troubles.databaseLoad.pending() ||
    troubles.sharedLoad.pending() ||
    files.disk.isRefusalPending() ||
    files.isLimited() ||
    native?.isTroubled() === true ||
    tabs.some(({ app }) => app?.page.thread.isFrozen() === true)
  );
}

export function oldestOnTheWay(world: World): number {
  const { messageMs } = world.browser.kind.pace;
  return now(world) - HOPS_OF_AN_ANNOUNCEMENT * messageMs;
}

export function mayHearAgain(world: World): void {
  const oldest = oldestOnTheWay(world);
  for (const change of world.changes)
    if ((change.doneAtMs ?? oldest) >= oldest) change.mayComeTwice = true;
}

export function disturb(world: World): void {
  world.calm.from = now(world) + RECOVERS_WITHIN_MS;
  mayHearAgain(world);
}

export function noteTroubles(world: World): void {
  if (isTroubled(world)) disturb(world);
}

function somebodyMoves(world: World): void {
  noteMove(world.browser.people, now(world));
}

export function noticing<W extends World>(
  action: CatalogAction<W>
): CatalogAction<W> {
  return {
    ...action,
    act: async (world, ...args) => {
      somebodyMoves(world);
      noteTroubles(world);
      await action.act(world, ...args);
    },
  };
}

export function disturbing<W extends World>(
  action: CatalogAction<W>
): CatalogAction<W> {
  return {
    ...action,
    act: async (world, ...args) => {
      somebodyMoves(world);
      disturb(world);
      await action.act(world, ...args);
    },
  };
}

const OF_THE_OTHERS: ReadonlySet<string> = new Set([
  'closeOtherTabs',
  'killOtherTabs',
]);

function markLeaving(world: World, action: string, named: unknown): void {
  const doOthersLeave = OF_THE_OTHERS.has(action);
  for (const { at, app } of world.tabs) {
    const leaves = doOthersLeave ? at !== named : at === named;
    if (leaves && app !== null) app.view.isLeaving = true;
  }
  world.calm.leftAt = now(world);
}

export function leaving(
  action: CatalogAction<World>,
  how: 'says so' | 'is killed'
): CatalogAction<World> {
  return {
    ...action,
    act: async (world, ...args) => {
      const { calm } = world;
      somebodyMoves(world);
      noteTroubles(world);
      markLeaving(world, action.name, args[0]);
      if (how === 'is killed') calm.killedAt = now(world);
      await action.act(world, ...args);
      calm.leftAt = now(world);
      if (how === 'is killed') calm.killedAt = now(world);
    },
  };
}

export function newChange(world: World, page: number): Change {
  const mayComeTwice = now(world) < world.calm.from;
  const change: Change = { page, doneAtMs: null, mayComeTwice };
  world.changes.push(change);
  return change;
}
