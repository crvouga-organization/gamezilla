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

export type Tier = 'product' | 'platform';
export type SpecsFrom = string | readonly string[] | null;

export interface RegistryContext {
  readonly id: string;
  readonly tier: Tier;
  readonly test: string;
  readonly specsFrom?: SpecsFrom;
  readonly game?: boolean;
}

export interface RegistryApp {
  readonly oldPath: string;
  readonly oldName: string;
  readonly newName: string;
  readonly note?: string;
}

export interface RegistryPackage extends RegistryApp {
  readonly tier: Tier;
  readonly context: string;
  readonly game?: string;
}

export interface PathMove {
  readonly from: string;
  readonly to: string;
}

export interface Registry {
  readonly contexts: readonly RegistryContext[];
  readonly packages: readonly RegistryPackage[];
  readonly apps: readonly RegistryApp[];
  readonly specFiles?: readonly PathMove[];
  readonly deleted?: readonly string[];
  readonly removeAfterMove?: readonly string[];
}

export interface WorkspaceMove extends PathMove {
  readonly oldName: string;
  readonly name: string;
}

const isTier: Guard<Tier> = (value): value is Tier =>
  value === 'product' || value === 'platform';
const isStrings = arrayOf(isString);
const isSpecsFrom: Guard<SpecsFrom> = (value): value is SpecsFrom =>
  value === null || isString(value) || isStrings(value);

export const isRegistry: Guard<Registry> = objectOf({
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

export function normalizePath(raw: string): string {
  return raw.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

export function packagePath(row: RegistryPackage): string {
  return row.game
    ? `product/games/${row.game}/${row.newName}`
    : `${row.tier}/${row.context}/${row.newName}`;
}

export function appPath(row: RegistryApp): string {
  return `apps/${row.newName}`;
}

export function specSources(context: RegistryContext): readonly string[] {
  const from = context.specsFrom ?? [];
  return (isString(from) ? [from] : from)
    .map(normalizePath)
    .filter((path) => path !== '');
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

export function specMoves(registry: Registry): readonly PathMove[] {
  return [
    ...registry.contexts.flatMap((context) => {
      const { game, id, tier } = context;
      const to = game ? `product/games/${id}/specs` : `${tier}/${id}/specs`;
      return specSources(context).map((from) => ({ from, to }));
    }),
    ...(registry.specFiles ?? []).map(({ from, to }) => ({
      from: normalizePath(from),
      to: normalizePath(to),
    })),
  ];
}

export function registryMoves(registry: Registry): readonly PathMove[] {
  return [...workspaceMoves(registry), ...specMoves(registry)];
}

export function isWithin(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent}/`);
}

export function translatePath(
  path: string,
  moves: readonly PathMove[]
): string {
  const clean = normalizePath(path);
  const [longest] = moves
    .filter(({ from }) => isWithin(clean, from))
    .sort((a, b) => b.from.length - a.from.length);
  if (longest === undefined) return path;
  const moved = longest.to + clean.slice(longest.from.length);
  return path.endsWith('/') ? `${moved}/` : moved;
}

export function reverseMoves(moves: readonly PathMove[]): readonly PathMove[] {
  return moves.map(({ from, to }) => ({ from: to, to: from }));
}

export function isDeletedPath(path: string, registry: Registry): boolean {
  const clean = normalizePath(path);
  return (registry.deleted ?? []).some((gone) =>
    isWithin(clean, normalizePath(gone))
  );
}
