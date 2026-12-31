// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import {
  arrayOf,
  type Guard,
  isBoolean,
  isString,
  objectOf,
  optional,
  parseChecked,
} from '../scripts/checked-shape';

type Tier = 'product' | 'platform';
type SpecsFrom = string | readonly string[] | null;

interface RegistryContext {
  readonly id: string;
  readonly tier: Tier;
  readonly test: string;
  readonly specsFrom?: SpecsFrom;
  readonly game?: boolean;
}

interface RegistryApp {
  readonly oldPath: string;
  readonly oldName: string;
  readonly newName: string;
  readonly note?: string;
}

interface RegistryPackage extends RegistryApp {
  readonly tier: Tier;
  readonly context: string;
  readonly game?: string;
}

interface PathMove {
  readonly from: string;
  readonly to: string;
}

interface Registry {
  readonly contexts: readonly RegistryContext[];
  readonly packages: readonly RegistryPackage[];
  readonly apps: readonly RegistryApp[];
  readonly specFiles?: readonly PathMove[];
  readonly deleted?: readonly string[];
  readonly removeAfterMove?: readonly string[];
}

interface WorkspaceMove extends PathMove {
  readonly oldName: string;
  readonly name: string;
}

const isTier: Guard<Tier> = (value): value is Tier =>
  value === 'product' || value === 'platform';
const isStrings = arrayOf(isString);
const isSpecsFrom: Guard<SpecsFrom> = (value): value is SpecsFrom =>
  value === null || isString(value) || isStrings(value);

const isRegistry: Guard<Registry> = objectOf({
  contexts: arrayOf(
    objectOf({
      id: isString,
      tier: isTier,
      test: isString,
      specsFrom: optional(isSpecsFrom),
      game: optional(isBoolean),
    })
  ),
  packages: arrayOf(
    objectOf({
      oldPath: isString,
      oldName: isString,
      newName: isString,
      tier: isTier,
      context: isString,
      game: optional(isString),
      note: optional(isString),
    })
  ),
  apps: arrayOf(
    objectOf({
      oldPath: isString,
      oldName: isString,
      newName: isString,
      note: optional(isString),
    })
  ),
  specFiles: optional(arrayOf(objectOf({ from: isString, to: isString }))),
  deleted: optional(isStrings),
  removeAfterMove: optional(isStrings),
});

export function readRegistry(file: string): Registry {
  return parseChecked(isRegistry, readFileSync(file, 'utf8'), file);
}

function normalizePath(raw: string): string {
  return raw.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function packagePath(row: RegistryPackage): string {
  return row.game
    ? `product/games/${row.game}/${row.newName}`
    : `${row.tier}/${row.context}/${row.newName}`;
}

function appPath(row: RegistryApp): string {
  return `apps/${row.newName}`;
}

export function workspaceMoves(registry: Registry): readonly WorkspaceMove[] {
  return [
    ...registry.packages.map((row) => ({
      from: normalizePath(row.oldPath),
      to: packagePath(row),
      oldName: row.oldName,
      name: `@${row.tier}/${row.newName}`,
    })),
    ...registry.apps.map((row) => ({
      from: normalizePath(row.oldPath),
      to: appPath(row),
      oldName: row.oldName,
      name: `@apps/${row.newName}`,
    })),
  ];
}
