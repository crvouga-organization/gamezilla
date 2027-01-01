import { describe, expect, test } from 'bun:test';
import {
  parseModuleSpecDemands,
  parsePureBarrelReexports,
} from '@product/app-shell-vite-server/opening-chunk-demands';
import {
  openingChunkModules,
  openingChunks,
  staticModuleClosure,
} from '@product/app-shell-vite-server/opening-chunks';

const GRAPH: Readonly<Record<string, readonly string[]>> = {
  '/src/root.ts': ['/feedback.ts', '/env.ts'],
  '/feedback.ts': ['/solid.js'],
  '/env.ts': ['/solid.js'],
  '/src/main.tsx': ['/env.ts', '/app.tsx'],
  '/app.tsx': ['/screen.tsx', '/solid.js'],
  '/screen.tsx': [],
  '/space.tsx': ['/board.tsx', '/screen.tsx'],
};
const importsOf = (id: string) => GRAPH[id] ?? [];

function matchBarrelReexport(
  entry: ReturnType<typeof parsePureBarrelReexports> extends
    | readonly (infer T)[]
    | null
    ? T
    : never,
  needed: ReadonlySet<string> | '*'
): readonly [string, ReadonlySet<string>] | null {
  const target = entry.spec === './prefs' ? '/src/prefs' : '/src/heavy';
  if (needed === '*') return [target, new Set(entry.bindings.values())];
  const matched = [...needed].flatMap((name) => {
    const local = entry.bindings.get(name);
    return local === undefined ? [] : [local];
  });
  return matched.length > 0 ? [target, new Set(matched)] : null;
}

function resolveMockBarrelImports(
  code: Readonly<Record<string, string>>,
  id: string,
  needed: ReadonlySet<string> | '*'
): ReadonlyMap<string, ReadonlySet<string> | '*'> {
  const next = new Map<string, ReadonlySet<string> | '*'>();
  const reexports = parsePureBarrelReexports(code[id] ?? '');
  if (reexports !== null) {
    for (const entry of reexports) {
      const matched = matchBarrelReexport(entry, needed);
      if (matched !== null) next.set(matched[0], matched[1]);
    }
    return next;
  }
  for (const [spec, demand] of parseModuleSpecDemands(code[id] ?? '')) {
    if (spec === './barrel') next.set('/src/barrel', demand);
  }
  return next;
}

describe('openingChunkModules closures', () => {
  test('a closure follows static imports and survives cycles', () => {
    const cyclic = (id: string) => (id === 'a' ? ['b'] : ['a']);
    expect([...staticModuleClosure(['a'], cyclic)].sort()).toEqual(['a', 'b']);
  });

  test('the startup script keeps its own graph; the opening takes the rest of its own', () => {
    const groups = openingChunkModules({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      importsOf,
    });
    expect([...groups.startup].sort()).toEqual([
      '/env.ts',
      '/feedback.ts',
      '/solid.js',
    ]);
    expect([...groups.opening].sort()).toEqual(['/app.tsx', '/screen.tsx']);
  });

  test('deferred modules stay out of both groups', () => {
    const groups = openingChunkModules({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      importsOf,
    });
    for (const deferred of ['/space.tsx', '/board.tsx']) {
      expect(groups.startup.has(deferred)).toBe(false);
      expect(groups.opening.has(deferred)).toBe(false);
    }
  });
});

describe('openingChunkModules barrel and ui-sdk pruning', () => {
  test.each(['renderer', 'index'])(
    '%s re-exports leave deferred pickers outside startup',
    (entry) => {
      const renderer = '/node_modules/@ui-sdk/core/dist/' + entry + '.js';
      const graph: Record<string, string[]> = {
        '/main': [renderer, '/button'],
        [renderer]: ['/button', '/combobox'],
        '/combobox': ['/picker'],
      };
      const { opening } = openingChunkModules({
        startup: '/root',
        opening: '/main',
        importsOf: (id) => graph[id] ?? [],
      });
      expect([...opening].sort()).toEqual(['/button', renderer]);
    }
  );

  test('pure barrel re-export pruning keeps only demanded opening submodules', () => {
    const code: Record<string, string> = {
      '/src/root.ts': '',
      '/src/main.tsx': `import { AppPreferences } from './barrel';`,
      '/src/barrel': `export { AppPreferences } from './prefs';\nexport { HeavyRuntime } from './heavy';`,
      '/src/prefs': `export function AppPreferences() { return null; }`,
      '/src/heavy': `export function HeavyRuntime() { return null; }`,
    };
    const graph: Record<string, readonly string[]> = {
      '/src/root.ts': [],
      '/src/main.tsx': ['/src/barrel'],
      '/src/barrel': ['/src/prefs', '/src/heavy'],
      '/src/prefs': [],
      '/src/heavy': [],
    };
    const groups = openingChunkModules({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      importsOf: (id) => graph[id] ?? [],
      pureBarrels: new Set(['/src/barrel']),
      usedImportsOf: (id, needed) => resolveMockBarrelImports(code, id, needed),
    });
    expect([...groups.opening].sort()).toEqual(['/src/prefs']);
    expect(groups.opening.has('/src/barrel')).toBe(false);
    expect(groups.opening.has('/src/heavy')).toBe(false);
  });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readNested(root: unknown, keys: readonly string[]): unknown {
  let current: unknown = root;
  for (const key of keys) {
    if (!isRecord(current)) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

function readSplittingGroups(
  plugin: ReturnType<typeof openingChunks>
): readonly Record<string, unknown>[] {
  if (typeof plugin.config !== 'function') {
    throw new Error('openingChunks plugin must expose a config function');
  }
  const built: unknown = Reflect.apply(plugin.config, undefined, [
    {},
    { command: 'build', mode: 'production' },
  ]);
  const groups = readNested(built, [
    'build',
    'rolldownOptions',
    'output',
    'codeSplitting',
    'groups',
  ]);
  if (!Array.isArray(groups)) throw new Error('expected codeSplitting groups');
  return groups.filter(isRecord);
}

describe('openingChunks', () => {
  test('orders startup, optional openingGroups, and fallback opening without maxSize', () => {
    const layered = readSplittingGroups(
      openingChunks({
        startup: '/src/root.ts',
        opening: '/src/main.tsx',
        openingGroups: [
          {
            name: 'opening-vendor',
            match: (id) => id.includes('/node_modules/'),
          },
          { name: 'opening-pkgs', match: (id) => id.includes('/pkgs/') },
        ],
      })
    );
    expect(layered.map((group) => group['name'])).toEqual([
      'startup',
      'opening-vendor',
      'opening-pkgs',
      'opening',
    ]);
    expect(layered.map((group) => group['priority'])).toEqual([4, 3, 2, 1]);
    for (const group of layered) {
      expect(Object.hasOwn(group, 'maxSize')).toBe(false);
    }

    const base = readSplittingGroups(
      openingChunks({
        startup: '/src/root.ts',
        opening: '/src/main.tsx',
      })
    );
    expect(base.map((group) => group['name'])).toEqual(['startup', 'opening']);
    expect(base.map((group) => group['priority'])).toEqual([2, 1]);
    for (const group of base) {
      expect(Object.hasOwn(group, 'maxSize')).toBe(false);
    }
  });
});

test('boot entries group their dependencies only after opening chunks claim shared modules', () => {
  const groups = readSplittingGroups(
    openingChunks({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      isolatedEntries: ['/runtime/screen-icons.ts'],
      bootEntries: ['/runtime/boot.ts'],
      deferredEntries: ['/runtime/search.tsx'],
    })
  );
  expect(
    groups.find((group) => group['name'] === 'screen-icons')
  ).toMatchObject({
    priority: 3,
    includeDependenciesRecursively: false,
  });
  const boot = groups.find((group) => group['name'] === 'boot');
  const deferred = groups.find((group) => group['name'] === 'search');
  expect(boot).toMatchObject({
    name: 'boot',
    priority: 0,
    includeDependenciesRecursively: true,
  });
  expect(deferred).toMatchObject({
    name: 'search',
    priority: 0,
  });
  expect(Object.hasOwn(deferred ?? {}, 'includeDependenciesRecursively')).toBe(
    false
  );
  const matches = boot?.['test'];
  if (typeof matches !== 'function') throw new Error('Missing boot matcher');
  expect(matches('/repo/runtime/boot.ts')).toBe(true);
  expect(matches('/repo/other/boot.ts')).toBe(false);
});

test('a named pack of modules shares one chunk, claimed in list order', () => {
  const groups = readSplittingGroups(
    openingChunks({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      bootEntries: [
        { name: 'room-state', entries: ['/room/log.ts', '/room/seats.ts'] },
        '/runtime/search.tsx',
      ],
    })
  );
  const names = groups.map((group) => group['name']);
  expect(names.indexOf('room-state')).toBeLessThan(names.indexOf('search'));
  const matches = groups.find((group) => group['name'] === 'room-state')?.[
    'test'
  ];
  if (typeof matches !== 'function') throw new Error('Missing pack matcher');
  expect(matches('/repo/room/log.ts')).toBe(true);
  expect(matches('/repo/room/seats.ts')).toBe(true);
  expect(matches('/repo/runtime/search.tsx')).toBe(false);
});

test('buildEnd skips specifier resolution for modules unreachable from startup and opening', async () => {
  const plugin = openingChunks({
    startup: '/src/root.ts',
    opening: '/src/main.tsx',
  });
  const modules: Record<
    string,
    { readonly code: string; readonly importedIds: string[] }
  > = {
    '/src/root.ts': { code: "import './boot';", importedIds: ['/src/boot.ts'] },
    '/src/boot.ts': { code: 'export const x = 1;', importedIds: [] },
    '/src/main.tsx': { code: "import './app';", importedIds: ['/src/app.tsx'] },
    '/src/app.tsx': { code: 'export const y = 2;', importedIds: [] },
    '/src/deferred-game.tsx': {
      code: "import './heavy';",
      importedIds: ['/src/heavy.ts'],
    },
    '/src/heavy.ts': { code: 'export const z = 3;', importedIds: [] },
  };
  const resolvedImporters: string[] = [];
  const context = {
    getModuleIds: () => Object.keys(modules).values(),
    getModuleInfo: (id: string) => modules[id] ?? null,
    resolve: async (spec: string, importer: string) => {
      resolvedImporters.push(importer);
      const map: Record<string, string> = {
        './boot': '/src/boot.ts',
        './app': '/src/app.tsx',
        './heavy': '/src/heavy.ts',
      };
      const id = map[spec];
      return id ? { id } : null;
    },
  };
  const hook = plugin.buildEnd;
  if (typeof hook !== 'function') throw new Error('Missing buildEnd hook');
  await Reflect.apply(hook, context, []);
  expect(resolvedImporters).not.toContain('/src/deferred-game.tsx');
  expect(new Set(resolvedImporters)).toEqual(
    new Set(['/src/root.ts', '/src/main.tsx'])
  );
});
