// @io-wall-ok filesystem

import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import { DESIGN_SYSTEM_PACKAGES } from './design-system-packages';
import {
  flatTierViolations,
  languageViolations,
  nativeGraphViolations,
  nativeSourceViolations,
} from './language-boundaries';
import {
  gameDomainViolations,
  gameIdentityViolations,
  gamePluginViolations,
  gameViolations,
} from './package-game-rules';
import {
  categoryOf,
  compact,
  type Manifest,
  type ModuleFile,
} from './package-manifest';
import { CATEGORIES, type Category } from './package-names';
import { platformLoadViolation } from './package-platform-loads';
import { privatePackageImports } from './private-package-imports';
import { isProductionSource } from './production-source';
import { reviewBoundaryViolations } from './review-boundaries';
import { type SourceImport, sourceImports } from './source-imports';
import { workspaceImportViolations } from './workspace-edges';
import {
  readWorkspaceModel,
  tierOf,
  type WorkspaceModel,
  type WorkspacePackage,
  workspaceName,
  workspaceRoot,
} from './workspace-model';

const ALLOWED: Readonly<Record<Category, readonly Category[]>> = {
  shared: ['shared', 'isomorphic'],
  isomorphic: ['shared', 'isomorphic'],
  client: ['client', 'shared', 'isomorphic'],
  server: ['server', 'shared', 'isomorphic'],
  harness: CATEGORIES,
};

const PLATFORM = ['auth', 'app-config', 'permissions', 'test-ids'] as const;

const SUBS = [
  'battleship',
  'billing',
  'chess',
  'connect-four',
  'friends',
  'games',
  'hearts',
  'light-cycles',
  'notifications',
  'numberlink',
  'pong',
  'profile',
  'quoridor',
  'search',
  'sokoban',
  'spaces',
  'user-search',
  'word-tiles',
] as const;

const COMPOSITION_ROOT = 'runtime';

const SHELLS = ['app', 'harness'] as const;

const FAMILIES = [
  ...PLATFORM,
  ...SUBS,
  COMPOSITION_ROOT,
  ...SHELLS,
  'sub',
].sort((a, b) => b.length - a.length);

const PRODUCT_FAMILIES = [
  [/^app-shell-(?:client|harness|server|shared)$/, COMPOSITION_ROOT],
  [/^app-shell-/, undefined],
  [/^app-module-/, 'sub'],
  [/^game-plugins-/, 'games'],
  [/^test-world-/, 'harness'],
] as const;

function startsFamily(name: string, family: string): boolean {
  return name === family || name.startsWith(family + '-');
}

export function familyOf(name: string): string | undefined {
  const [scope, family = ''] = name.split('/');
  if (scope === '@product') {
    const mapped = PRODUCT_FAMILIES.find(([pattern]) => pattern.test(family));
    if (mapped) return mapped[1];
  } else if (scope !== '@libs') return undefined;
  return FAMILIES.find((prefix) => startsFamily(family, prefix));
}

type Rule = {
  readonly forbidden: ReadonlySet<string>;
  readonly why: string;
};

const SHELL_RULE: Rule = {
  forbidden: new Set([...SUBS, COMPOSITION_ROOT]),
  why: "the shell is what a sub's own spec boots; naming a sub here puts every sub in every sub's build graph. Contribute through the SubClient / SubServer fold instead, or declare a port the composition root fills.",
};

const SUB_RULE: Rule = {
  forbidden: new Set([COMPOSITION_ROOT]),
  why: 'a sub must not import the composition root — that inverts the fold and drags every other sub in with it.',
};

const RULES: ReadonlyMap<string, Rule> = new Map([
  ...SHELLS.map((f) => [f, SHELL_RULE] as const),
  ...[...SUBS, ...PLATFORM].map((f) => [f, SUB_RULE] as const),
  [
    'sub',
    {
      forbidden: new Set([...SUBS, COMPOSITION_ROOT, ...SHELLS]),
      why: 'the manifest algebra is generic over what subs declare; it may not know a product sub, nor the shells that fold them.',
    },
  ],
]);

export function familyMayDependOn(family: string, dependency: string): boolean {
  const rule = RULES.get(family);
  if (rule === undefined) return true;
  return !rule.forbidden.has(dependency);
}

const MAX_PACKAGE_ENTRIES = 1_000_000;

type ImportContext = {
  readonly packageName: string;
  readonly path: string;
  readonly category: Category;
  readonly rule: Rule | undefined;
  readonly workspace: ReadonlyMap<string, Manifest>;
};

function leavesPackageViolation(
  path: string,
  specifier: string
): string | undefined {
  if (!specifier.startsWith('.') || !isProductionSource(path)) return undefined;
  const target = posix.join(posix.dirname(path), specifier);
  return target === '..' || target.startsWith('../')
    ? `${path}: ${specifier} leaves the package; import through the owning package's exports`
    : undefined;
}

function forbiddenFamilyImportViolation(
  context: ImportContext,
  dep: string | undefined
): string | undefined {
  if (!dep || !context.rule?.forbidden.has(familyOf(dep) ?? ''))
    return undefined;
  return `${context.path} imports ${dep}: ${context.rule.why}`;
}

function categoryImportViolation(
  reference: SourceImport,
  context: ImportContext,
  dep: string | undefined
): string | undefined {
  const depCategory =
    dep === undefined
      ? undefined
      : categoryOf(context.workspace.get(dep) ?? {});
  if (
    depCategory === undefined ||
    ALLOWED[context.category].includes(depCategory)
  )
    return undefined;
  const rpcType =
    reference.typeOnly &&
    context.category === 'client' &&
    depCategory === 'server';
  return rpcType
    ? undefined
    : `${context.path}: ${context.category} source imports ${depCategory} ${dep}`;
}

function sourceImportViolation(
  reference: SourceImport,
  context: ImportContext
): string | undefined {
  const spec = reference.specifier;
  const dep = workspaceName(spec);
  return (
    leavesPackageViolation(context.path, spec) ??
    forbiddenFamilyImportViolation(context, dep) ??
    categoryImportViolation(reference, context, dep) ??
    platformLoadViolation(reference, context)
  );
}

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies'] as const;

function forbiddenDeclarationViolation(
  dep: string,
  rule: Rule | undefined
): string | undefined {
  if (!rule?.forbidden.has(familyOf(dep) ?? '')) return undefined;
  return `package.json declares ${dep}: ${rule.why}`;
}

type CategoryContext = {
  readonly category: Category;
  readonly rule: Rule | undefined;
  readonly workspace: ReadonlyMap<string, Manifest>;
  readonly neutral: ReadonlySet<string> | undefined;
};

function workspaceLinkViolation(
  field: (typeof DEPENDENCY_FIELDS)[number],
  dep: string,
  version: string,
  context: CategoryContext
): string | undefined {
  if (!version.startsWith('workspace:') || !workspaceName(dep))
    return undefined;
  const depCategory = categoryOf(context.workspace.get(dep) ?? {});
  if (depCategory === undefined)
    return context.neutral?.has(dep)
      ? undefined
      : `${field} names ${dep}, whose name spells no category`;
  if (depCategory === 'harness' && context.category !== 'harness')
    return `${field} names harness ${dep}: only a harness depends on a harness`;
  if (
    field === 'dependencies' &&
    !ALLOWED[context.category].includes(depCategory)
  )
    return `${context.category} package depends on ${depCategory} ${dep}`;
  return undefined;
}

function declaredDependencyViolations(
  manifest: Manifest,
  context: CategoryContext
): string[] {
  return DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {}).flatMap(([dep, version]) =>
      compact([
        forbiddenDeclarationViolation(dep, context.rule),
        workspaceLinkViolation(field, dep, version, context),
      ])
    )
  );
}

function componentSliceNames(
  sources: readonly ModuleFile[]
): Set<string | undefined> {
  return new Set(
    sources
      .filter((file) => /^src\/[^/]+\/index\.tsx$/.test(file.path))
      .map((file) => file.path.split('/')[1])
  );
}

function isComponentSlice(
  path: string,
  componentSlices: ReadonlySet<string | undefined>
): boolean {
  return (
    /^src\/[^/]+\/[^/]+$/.test(path) && componentSlices.has(path.split('/')[1])
  );
}

function flatSourceViolation(
  path: string,
  componentSlice: boolean
): string | undefined {
  if (
    !path.startsWith('src/') ||
    !path.slice(4).includes('/') ||
    componentSlice
  )
    return undefined;
  return `${path}: src must be flat; split a vertical slice into its own package`;
}

export function categoryViolations(
  manifest: Manifest,
  options: {
    readonly tier: string;
    readonly designComponents?: boolean;
    readonly sources: readonly ModuleFile[];
    readonly neutral?: ReadonlySet<string>;
    readonly workspace?: ReadonlyMap<string, Manifest>;
  }
): readonly string[] {
  const category = categoryOf(manifest);
  if (category === undefined) {
    return [
      `package.json declares no category (one of ${CATEGORIES.join(', ')})`,
    ];
  }
  const context: CategoryContext = {
    category,
    rule: RULES.get(familyOf(manifest.name ?? '') ?? ''),
    neutral: options.neutral,
    workspace: options.workspace ?? new Map(),
  };
  const mayGroupComponents =
    category === 'client' &&
    (tierOf(options.tier) === 'platform' || options.designComponents === true);
  const componentSlices = componentSliceNames(
    mayGroupComponents ? options.sources : []
  );
  return [
    ...declaredDependencyViolations(manifest, context),
    ...options.sources.flatMap((file) => [
      ...compact([
        flatSourceViolation(
          file.path,
          isComponentSlice(file.path, componentSlices)
        ),
      ]),
      ...sourceImports(file.text, file.path).flatMap((reference) =>
        compact([
          sourceImportViolation(reference, {
            packageName: manifest.name ?? '',
            path: file.path,
            category,
            rule: context.rule,
            workspace: context.workspace,
          }),
        ])
      ),
    ]),
  ];
}

function declaredGameApiViolations(
  manifest: Manifest,
  name: string,
  modules: ReadonlySet<string>
): string[] {
  const api = manifest.gameApi;
  if (api === undefined) return [];
  return compact([
    api.length > 0 && manifest.gameRegistry === true
      ? `${name} offers a game API and composes concrete games: framework contracts must receive games through ports, never a registry`
      : undefined,
    manifest.game === undefined
      ? undefined
      : `${name} is a game of ${manifest.game} and declares a game API: only framework packages offer one`,
    ...api
      .filter((module) => !modules.has(module))
      .map(
        (module) =>
          `gameApi lists "${module}", which ${name} does not have (src/${module}.ts): list only modules a game may import`
      ),
  ]);
}

function gameApiImportViolation(
  path: string,
  specifier: string,
  workspace: ReadonlyMap<string, Manifest>
): string | undefined {
  const match = /^(@[^/]+\/[^/]+)\/(.+)$/.exec(specifier);
  if (match === null) return undefined;
  const [, dependency = '', module = ''] = match;
  const api = workspace.get(dependency)?.gameApi;
  if (api === undefined || api.includes(module)) return undefined;
  return `${path}: imports ${specifier}, which is ${dependency}'s own implementation, not its game API (${api.length === 0 ? 'it offers games none' : api.join(', ')}). A game depends on what the framework promises: use a public module, add a focused read, action or fixture helper to one, or move a test of the framework's own behaviour into the framework`;
}

function importedGameApiViolations(
  sources: readonly ModuleFile[],
  workspace: ReadonlyMap<string, Manifest>
): string[] {
  return sources.flatMap((file) =>
    sourceImports(file.text, file.path).flatMap(({ specifier }) =>
      compact([gameApiImportViolation(file.path, specifier, workspace)])
    )
  );
}

export function gameApiViolations(
  manifest: Manifest,
  options: {
    readonly workspace: ReadonlyMap<string, Manifest>;
    readonly modules: ReadonlySet<string>;
    readonly sources: readonly ModuleFile[];
  }
): readonly string[] {
  const name = manifest.name ?? '';
  return [
    ...declaredGameApiViolations(manifest, name, options.modules),
    ...(manifest.game === undefined
      ? []
      : importedGameApiViolations(options.sources, options.workspace)),
  ];
}

const NOT_OWNED = new Set([
  'node_modules',
  '.cache',
  '.turbo',
  '.build',
  'xcuserdata',
]);

type DirectoryEntry = { readonly path: string; readonly isDirectory: boolean };

function entriesOf(dir: string, prefix: string): DirectoryEntry[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .filter((entry) => !NOT_OWNED.has(entry.name))
    .map((entry) => ({
      path: prefix === '' ? entry.name : `${prefix}/${entry.name}`,
      isDirectory: entry.isDirectory(),
    }));
}

function packageFiles(dir: string): string[] {
  const out: string[] = [];
  const pending = entriesOf(dir, '').reverse();
  for (let steps = 0; steps < MAX_PACKAGE_ENTRIES; steps++) {
    const next = pending.pop();
    if (next === undefined) return out;
    if (next.isDirectory) pending.push(...entriesOf(dir, next.path).reverse());
    else out.push(next.path);
  }
  throw new Error(
    `packageFiles: ${dir} holds more than ${MAX_PACKAGE_ENTRIES} entries`
  );
}

function languageAndNativeViolations(
  pkgDir: string,
  manifest: WorkspacePackage,
  workspace: WorkspaceModel
): readonly string[] {
  const native = {
    dir: manifest.dir,
    files: manifest.language === 'typescript' ? [] : packageFiles(pkgDir),
    read: (path: string) => readFileSync(join(pkgDir, path), 'utf8'),
    packagesByDir: new Map(
      workspace.packages.map((pkg) => [pkg.dir, pkg.name])
    ),
  };
  return [
    ...languageViolations(manifest, { workspace: workspace.byName }),
    ...(workspace.modern
      ? []
      : flatTierViolations(manifest, manifest.tier ?? '', workspace.byName)),
    ...nativeGraphViolations(manifest, native),
    ...nativeSourceViolations(manifest, native),
  ];
}

function productGameIdentities(
  manifest: WorkspacePackage,
  modules: readonly ModuleFile[],
  workspace: WorkspaceModel
) {
  if (manifest.tier !== 'product') return [];
  return gameIdentityViolations(manifest, {
    gameIds: new Set(workspace.packages.flatMap((pkg) => pkg.game ?? [])),
    sources: modules.filter(({ path }) => /^(src|tests)\//.test(path)),
  });
}

export function packageBoundaryViolations(
  pkgDir: string,
  modules: readonly { readonly path: string; readonly text: string }[],
  stylesheets: readonly ModuleFile[] = []
): readonly string[] {
  const root = workspaceRoot(pkgDir);
  const dir = slashPath(relative(root, pkgDir));
  const manifests = readWorkspaceModel(root);
  const workspace = manifests.byName;
  const manifest = manifests.byDir.get(dir);
  if (!manifest) return [`missing workspace package for ${dir}`];
  const tier = manifest.tier ?? '';
  const src = modules.filter((file) => file.path.startsWith('src/'));
  const production = src.filter(
    (file) => !/\.test\.[cm]?[jt]sx?$/.test(file.path)
  );
  return [
    ...reviewBoundaryViolations(
      manifest,
      [...modules, ...stylesheets],
      manifests
    ),
    ...privatePackageImports({
      dir,
      files: modules,
      workspace,
      owner: manifests.owner,
    }),
    ...categoryViolations(manifest, {
      tier,
      designComponents: DESIGN_SYSTEM_PACKAGES.has(dir),
      workspace,
      neutral: new Set(
        [...workspace]
          .filter(([, other]) => other.language === 'neutral')
          .map(([name]) => name)
      ),
      sources: production,
    }),
    ...languageAndNativeViolations(pkgDir, manifest, manifests),
    ...gameViolations(manifest, workspace),
    ...workspaceImportViolations(manifest, modules, manifests),
    ...gameDomainViolations(manifest, { sources: production }),
    ...gamePluginViolations(manifest, workspace, tier),
    ...gameApiViolations(manifest, {
      workspace,
      modules: new Set(
        src.map(({ path }) => path.slice(4).replace(/\.[cm]?[jt]sx?$/, ''))
      ),
      sources: modules.filter(({ path }) =>
        /^(src|tests|scripts)\//.test(path)
      ),
    }),
    ...productGameIdentities(manifest, modules, manifests),
  ];
}
