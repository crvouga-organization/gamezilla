import type { BrowserThread } from '@platform/browser-model-harness/browser-thread';
import {
  tabFaults,
  watchBrowserEffects,
} from '@platform/browser-model-harness/lifecycle-faults';
import { busyFault } from '@platform/browser-model-harness/tab-actions';
import { killTab } from '@platform/browser-model-harness/tab-moves';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import { DATABASE } from './browser-page';
import type { World } from './browser-world';
import { DATA_STARTS_AT, mainFiles } from './kept-rows';
import { beginLoss, endLoss } from './work-ledger';

const HEADER_BYTES = 100;
const NONSENSE = 0x5a;

export function databaseWorkersInUse({
  browser,
}: World): readonly BrowserThread[] {
  const { workers, files } = browser;
  return [...workers.keys()].filter((thread) => files.heldBy(thread) > 0);
}

export function canDamageFile({ browser }: World): boolean {
  const [file] = mainFiles(browser.files, DATABASE);
  return (
    file !== undefined &&
    file.size > DATA_STARTS_AT + HEADER_BYTES &&
    file.bytes
      .subarray(DATA_STARTS_AT, DATA_STARTS_AT + HEADER_BYTES)
      .some((byte) => byte !== NONSENSE)
  );
}

export const isFileHeld = ({ browser }: World): boolean =>
  mainFiles(browser.files, DATABASE).some(({ holders }) => holders.size > 0);

export function damageFile(world: World): void {
  const [file] = mainFiles(world.browser.files, DATABASE);
  if (file === undefined || !canDamageFile(world)) return;
  if (isFileHeld(world)) endBrowser(world);
  file.bytes.fill(NONSENSE, DATA_STARTS_AT, DATA_STARTS_AT + HEADER_BYTES);
  world.browser.files.touch();
  const loss = beginLoss(world.ledger);
  if (world.kept().state === 'readable') endLoss(world.ledger, loss, false);
}

export const canEvict = ({ browser }: World): boolean =>
  browser.files.filesIn().length > 0;

export function evictStorage(world: World): void {
  if (!canEvict(world)) return;
  endBrowser(world);
  const loss = beginLoss(world.ledger);
  world.browser.files.evict();
  endLoss(world.ledger, loss, true);
}

export function endBrowser(world: World): void {
  for (const { at } of world.tabs) killTab(world, at);
}

export const watchDatabaseFaults = combineFaults<World>(
  watchBrowserEffects(({ kind }) => [
    'databaseWorkerFailsToLoad',
    'handlesLinger',
    'storageIsFull',
    'diskRefuses',
    ...(kind.hasSharedWorkers ? ['sharedWorkerFailsToLoad'] : []),
  ]),
  directFaults<World>((world) => {
    const { browser, sharedWorkers } = world;
    const threads = sharedWorkers.threads();
    const damage = canDamageFile(world);
    return {
      ...tabFaults(world),
      databaseWorkerIsBusy: busyFault(browser, databaseWorkersInUse(world)),
      fileIsDamaged: { choices: damage ? [[0]] : [], evidence: damage },
      storageIsEvicted: {
        choices: canEvict(world) ? [[0]] : [],
        evidence: browser.files.filesIn().length,
      },
      ...(browser.kind.hasSharedWorkers
        ? {
            sharedWorkerIsBusy: busyFault(browser, threads),
            sharedWorkerEnds: {
              choices: threads.length > 0 ? [[0]] : [],
              evidence: browser.troubles.endedSharedWorkers,
            },
          }
        : {}),
    };
  })
);
