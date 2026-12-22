import type { Driver } from './driver';
import type { Inventory } from './inventory';
import { EMPTY_INVENTORY, hasErrorTexts, hasInventory } from './inventory';

export type Actor<S> = (s: S) => Driver | null;

async function readInventory(driver: Driver | null): Promise<Inventory> {
  if (driver === null) return EMPTY_INVENTORY;
  if (!hasInventory(driver)) return EMPTY_INVENTORY;
  return driver.inventory();
}

export async function errors<S>(
  s: S,
  actor: Actor<S>
): Promise<readonly string[]> {
  const driver = actor(s);
  if (driver !== null && hasErrorTexts(driver)) return driver.errorTexts();
  return [...(await readInventory(driver)).errors];
}
