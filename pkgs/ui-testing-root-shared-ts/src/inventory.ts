import type { Driver } from './driver';

export type InventoryItem = {
  readonly testId: string;
  readonly role?: string;
  readonly accessibleName?: string;
  readonly text?: string;
  readonly structuralPath: string;
};

export type Inventory = {
  readonly pressables: readonly InventoryItem[];
  readonly inputs: readonly InventoryItem[];
  readonly canGoBack: boolean;
  readonly screen: string | null;
  readonly errors: readonly string[];
};

export type InventoryCapable = {
  readonly inventory: () => Promise<Inventory>;
};

export function hasInventory(
  driver: Driver
): driver is Driver & InventoryCapable {
  return 'inventory' in driver && typeof driver.inventory === 'function';
}

export type ErrorTextsCapable = {
  readonly errorTexts: () => Promise<readonly string[]>;
};

export function hasErrorTexts(
  driver: Driver
): driver is Driver & ErrorTextsCapable {
  return 'errorTexts' in driver && typeof driver.errorTexts === 'function';
}

export const EMPTY_INVENTORY: Inventory = {
  pressables: [],
  inputs: [],
  canGoBack: false,
  screen: null,
  errors: [],
};
