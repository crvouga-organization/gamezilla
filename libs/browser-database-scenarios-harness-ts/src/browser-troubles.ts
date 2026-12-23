import { killTab } from '@pkgs/browser-model-harness-ts/browser-tabs';
import type { BrowserThread } from '@pkgs/browser-model-harness-ts/browser-thread';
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
    file.holders.size === 0 &&
    file.size > DATA_STARTS_AT + HEADER_BYTES
  );
}

export function damageFile(world: World): void {
  const [file] = mainFiles(world.browser.files, DATABASE);
  if (file === undefined || !canDamageFile(world)) return;
  file.bytes.fill(NONSENSE, DATA_STARTS_AT, DATA_STARTS_AT + HEADER_BYTES);
  world.browser.files.touch();
  const loss = beginLoss(world.ledger);
  if (world.kept().state === 'readable') endLoss(world.ledger, loss, false);
}

export function canEvict({ tabs }: World): boolean {
  return tabs.every(({ state }) => state === 'closed');
}

export function evictStorage(world: World): void {
  if (!canEvict(world)) return;
  const loss = beginLoss(world.ledger);
  world.browser.files.evict();
  endLoss(world.ledger, loss, true);
}

export function endBrowser(world: World): void {
  for (const { at } of world.tabs) killTab(world, at);
}
