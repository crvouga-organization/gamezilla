import { walkDepthFirst } from '@platform/vite-exports-server/depth-first';
import type { Plugin } from 'vite';
import {
  type BarrelReexport,
  type ImportDemand,
  mergeDemand,
  parseModuleSpecDemands,
  parsePureBarrelReexports,
} from './opening-chunk-demands.ts';

export type UsedImportsOf = (
  id: string,
  needed: ImportDemand
) => ReadonlyMap<string, ImportDemand>;

type DemandFrame = {
  readonly id: string;
  readonly demand: ImportDemand;
};

function unvisitedDemand(
  seen: Map<string, Set<string> | '*'>,
  frame: DemandFrame
): ImportDemand | null {
  const prev = seen.get(frame.id);
  if (prev === '*') return null;
  if (frame.demand === '*') {
    seen.set(frame.id, '*');
    return '*';
  }
  const fresh = [...frame.demand].filter((name) => !prev?.has(name));
  if (prev !== undefined && fresh.length === 0) return null;
  const next = prev ?? new Set<string>();
  for (const name of fresh) next.add(name);
  seen.set(frame.id, next);
  return prev === undefined ? frame.demand : new Set(fresh);
}

export function staticModuleClosure(
  roots: readonly string[],
  importsOf: (id: string) => readonly string[],
  usedImportsOf?: UsedImportsOf
): Set<string> {
  if (usedImportsOf === undefined) {
    const closure = new Set<string>();
    walkDepthFirst([...roots].reverse(), (id) => {
      if (closure.has(id)) return [];
      closure.add(id);
      return [...importsOf(id)].reverse();
    });
    return closure;
  }
  const seen = new Map<string, Set<string> | '*'>();
  walkDepthFirst<DemandFrame>(
    roots.map((id) => ({ id, demand: '*' })),
    (frame) => {
      const fresh = unvisitedDemand(seen, frame);
      if (fresh === null) return [];
      return [...usedImportsOf(frame.id, fresh).entries()].map(
        ([id, demand]) => ({ id, demand })
      );
    }
  );
  return new Set(seen.keys());
}

export function openingChunkModules(args: {
  readonly startup: string;
  readonly opening: string;
  readonly importsOf: (id: string) => readonly string[];
  readonly usedImportsOf?: UsedImportsOf | undefined;
  readonly pureBarrels?: ReadonlySet<string> | undefined;
}): { readonly startup: Set<string>; readonly opening: Set<string> } {
  const isUiSdkEntry = (id: string): boolean =>
    id.endsWith('/@ui-sdk/core/dist/renderer.js') ||
    id.endsWith('/@ui-sdk/core/dist/index.js');
  const resolveUsed = args.usedImportsOf;
  const filteredUsed: UsedImportsOf | undefined = resolveUsed
    ? (id, needed) => (isUiSdkEntry(id) ? new Map() : resolveUsed(id, needed))
    : undefined;
  const startup = staticModuleClosure(
    [args.startup],
    args.importsOf,
    resolveUsed
  );
  const opening = staticModuleClosure(
    [args.opening],
    (id) => (isUiSdkEntry(id) ? [] : args.importsOf(id)),
    filteredUsed
  );
  for (const id of startup) opening.delete(id);
  startup.delete(args.startup);
  opening.delete(args.opening);
  if (args.pureBarrels !== undefined) {
    for (const id of args.pureBarrels) {
      startup.delete(id);
      opening.delete(id);
    }
  }
  return { startup, opening };
}

export type OpeningSubgroup = {
  readonly name: string;
  readonly match: (id: string) => boolean;
};

type OpeningGroupsState = ReturnType<typeof openingChunkModules>;

function openingCodeSplittingGroups(
  readGroups: () => OpeningGroupsState,
  subgroups: readonly OpeningSubgroup[]
) {
  return [
    {
      name: 'startup',
      test: (id: string) => readGroups().startup.has(id),
      priority: subgroups.length + 2,
    },
    ...subgroups.map((subgroup, index) => ({
      name: subgroup.name,
      test: (id: string) => readGroups().opening.has(id) && subgroup.match(id),
      priority: subgroups.length + 1 - index,
    })),
    {
      name: 'opening',
      test: (id: string) => readGroups().opening.has(id),
      priority: 1,
    },
  ];
}

type ModuleDemandEntry = {
  readonly importedIds: readonly string[];
  readonly barrel:
    | readonly {
        readonly targetId: string;
        readonly bindings: ReadonlyMap<string, string>;
      }[]
    | null;
  readonly resolvedDemands: ReadonlyMap<string, ImportDemand> | null;
};

function demandForBarrel(
  entry: ModuleDemandEntry,
  needed: ImportDemand
): ReadonlyMap<string, ImportDemand> {
  if (entry.barrel === null) {
    return new Map(entry.importedIds.map((depId) => [depId, '*']));
  }
  const next = new Map<string, ImportDemand>();
  for (const reexport of entry.barrel) {
    if (needed === '*') {
      const locals = new Set(reexport.bindings.values());
      if (locals.size > 0) {
        next.set(
          reexport.targetId,
          mergeDemand(next.get(reexport.targetId), locals)
        );
      }
      continue;
    }
    const matched = new Set<string>();
    for (const exported of needed) {
      const local = reexport.bindings.get(exported);
      if (local !== undefined) matched.add(local);
    }
    if (matched.size > 0) {
      next.set(
        reexport.targetId,
        mergeDemand(next.get(reexport.targetId), matched)
      );
    }
  }
  return next;
}

function resolveSpecs(
  importedIds: readonly string[],
  specs: readonly string[],
  lookupResolved: (spec: string) => string | null
): ReadonlyMap<string, string> | null {
  const mapped = new Map<string, string>();
  const importedSet = new Set(importedIds);
  for (const spec of specs) {
    const resolved = lookupResolved(spec);
    if (resolved === null || !importedSet.has(resolved)) return null;
    mapped.set(spec, resolved);
  }
  return mapped;
}

function demandForModule(
  entry: ModuleDemandEntry | undefined,
  needed: ImportDemand
): ReadonlyMap<string, ImportDemand> {
  if (entry === undefined) return new Map();
  if (entry.barrel !== null) return demandForBarrel(entry, needed);
  if (entry.resolvedDemands === null) {
    return new Map(entry.importedIds.map((depId) => [depId, '*']));
  }
  const result = new Map(entry.resolvedDemands);
  for (const depId of entry.importedIds) {
    if (!result.has(depId)) result.set(depId, '*');
  }
  return result;
}

async function mapSpecifiers(
  specs: Iterable<string>,
  importer: string,
  lookupSpec: (spec: string, importer: string) => Promise<string | null>
): Promise<ReadonlyMap<string, string>> {
  const list = [...specs];
  const resolved = await Promise.all(
    list.map((spec) => lookupSpec(spec, importer))
  );
  const mapped = new Map<string, string>();
  for (let index = 0; index < list.length; index += 1) {
    const spec = list[index];
    const hit = resolved[index];
    if (spec !== undefined && hit !== null && hit !== undefined) {
      mapped.set(spec, hit);
    }
  }
  return mapped;
}

async function analyzeOneModule(args: {
  readonly id: string;
  readonly code: string | null;
  readonly importedIds: readonly string[];
  readonly lookupSpec: (
    spec: string,
    importer: string
  ) => Promise<string | null>;
}): Promise<ModuleDemandEntry> {
  const { id, code, importedIds, lookupSpec } = args;
  if (code === null || importedIds.length === 0) {
    return { importedIds, barrel: null, resolvedDemands: null };
  }
  const rawBarrel: readonly BarrelReexport[] | null =
    parsePureBarrelReexports(code);
  if (rawBarrel !== null) {
    const specs = rawBarrel.map((entry) => entry.spec);
    const specToId = await mapSpecifiers(specs, id, lookupSpec);
    const mapped = resolveSpecs(
      importedIds,
      specs,
      (s) => specToId.get(s) ?? null
    );
    if (mapped !== null) {
      const barrel = rawBarrel.flatMap((entry) => {
        const targetId = mapped.get(entry.spec);
        return targetId === undefined
          ? []
          : [{ targetId, bindings: entry.bindings }];
      });
      return { importedIds, barrel, resolvedDemands: null };
    }
  }
  const parsed = parseModuleSpecDemands(code);
  const specMap = await mapSpecifiers(parsed.keys(), id, lookupSpec);
  const resolvedDemands = new Map<string, ImportDemand>();
  for (const [spec, demand] of parsed) {
    const targetId = specMap.get(spec);
    if (targetId === undefined) continue;
    resolvedDemands.set(
      targetId,
      mergeDemand(resolvedDemands.get(targetId), demand)
    );
  }
  return { importedIds, barrel: null, resolvedDemands };
}

async function analyzeModuleDemands(args: {
  readonly roots: readonly string[];
  readonly getModuleInfo: (
    id: string
  ) => { readonly code: string | null; readonly importedIds: string[] } | null;
  readonly resolveSpec: (
    spec: string,
    importer: string
  ) => Promise<string | null>;
}): Promise<{
  readonly usedImportsOf: UsedImportsOf;
  readonly pureBarrels: ReadonlySet<string>;
}> {
  const reachable = [
    ...staticModuleClosure(
      args.roots,
      (id) => args.getModuleInfo(id)?.importedIds ?? []
    ),
  ];
  const cache = new Map<string, ModuleDemandEntry>();
  const pureBarrels = new Set<string>();
  const specCache = new Map<string, Promise<string | null>>();
  const lookupSpec = (spec: string, importer: string) => {
    const key = `${importer}\0${spec}`;
    const existing = specCache.get(key);
    if (existing !== undefined) return existing;
    const pending = args.resolveSpec(spec, importer);
    specCache.set(key, pending);
    return pending;
  };
  await Promise.all(
    reachable.map(async (id) => {
      const info = args.getModuleInfo(id);
      if (info === null) return;
      const entry = await analyzeOneModule({
        id,
        code: info.code,
        importedIds: info.importedIds,
        lookupSpec,
      });
      if (entry.barrel !== null) pureBarrels.add(id);
      cache.set(id, entry);
    })
  );
  return {
    usedImportsOf: (id, needed) => demandForModule(cache.get(id), needed),
    pureBarrels,
  };
}

export type ChunkEntry =
  | string
  | { readonly name: string; readonly entries: readonly string[] };

function chunkEntryGroup(entry: ChunkEntry) {
  const { name, entries } =
    typeof entry === 'string'
      ? { name: entryGroupName(entry), entries: [entry] }
      : entry;
  return {
    name,
    test: (id: string) => entries.some((path) => id.endsWith(path)),
    priority: 0,
  };
}

function entryGroupName(entry: string): string {
  return entry.slice(entry.lastIndexOf('/') + 1).replace(/\.tsx?$/, '');
}

function buildEntryCodeSplittingGroups(args: {
  readonly bootEntries?: readonly ChunkEntry[];
  readonly deferredEntries?: readonly ChunkEntry[];
}) {
  const bootGroups = (args.bootEntries ?? []).map((entry) => ({
    ...chunkEntryGroup(entry),
    includeDependenciesRecursively: true,
  }));
  const deferredGroups = (args.deferredEntries ?? []).map(chunkEntryGroup);
  return [...bootGroups, ...deferredGroups];
}

export function openingChunks(args: {
  readonly startup: string;
  readonly opening: string;
  readonly bootEntries?: readonly ChunkEntry[];
  readonly deferredEntries?: readonly ChunkEntry[];
  readonly isolatedEntries?: readonly ChunkEntry[];
  readonly openingGroups?: readonly OpeningSubgroup[];
}): Plugin {
  let groups: OpeningGroupsState = {
    startup: new Set(),
    opening: new Set(),
  };
  const subgroups = args.openingGroups ?? [];
  const entryGroups = buildEntryCodeSplittingGroups(args);
  return {
    name: 'opening-chunks',
    apply: 'build',
    config: () => ({
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                ...(args.isolatedEntries ?? []).map((entry) => ({
                  ...chunkEntryGroup(entry),
                  priority: subgroups.length + 3,
                  includeDependenciesRecursively: false,
                })),
                ...openingCodeSplittingGroups(() => groups, subgroups),
                ...entryGroups,
              ],
            },
          },
        },
      },
    }),
    async buildEnd() {
      const ids = [...this.getModuleIds()];
      const find = (suffix: string) =>
        ids.find((candidate) => candidate.endsWith(suffix));
      const startup = find(args.startup);
      const opening = find(args.opening);
      if (startup === undefined || opening === undefined) return;
      const { usedImportsOf, pureBarrels } = await analyzeModuleDemands({
        roots: [startup, opening],
        getModuleInfo: (id) => this.getModuleInfo(id),
        resolveSpec: async (spec, importer) =>
          (await this.resolve(spec, importer))?.id ?? null,
      });
      groups = openingChunkModules({
        startup,
        opening,
        importsOf: (id) => this.getModuleInfo(id)?.importedIds ?? [],
        usedImportsOf,
        pureBarrels,
      });
    },
  };
}
