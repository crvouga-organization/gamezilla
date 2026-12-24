// @io-wall-ok filesystem
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  readWorkspaces,
  type Workspace,
  workspaceCategory,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';
import { isRecord, parseJson } from './json-narrow';
import { workspaceGlobs } from './workspace-globs';

const TURBO_ROOT = '$TURBO_ROOT$/';
const MANIFEST = '/package.json';
const CATALOG = '/catalog.json';
const SCENARIO_SOURCES = '/{src,tests,scripts,formal}/**';
const TYPESCRIPT = '/**/*.{ts,tsx}';
const MUTATIONS = '/src/**/*.{ts,tsx}';
const STORIES = [
  '/src/**/*.stories.tsx',
  '/src/**/*.example.tsx',
  '/storybook/**',
  '/tests/example-host.tsx',
];

function inputsFor(workspaces: readonly Workspace[], suffix: string): string[] {
  const parents = Map.groupBy(workspaces, ({ path }) => dirname(path));
  return [...parents].map(([parent, children]) => {
    const names = children.map(({ path }) => basename(path)).sort();
    const packages = names.length === 1 ? names[0] : `{${names.join(',')}}`;
    return `${TURBO_ROOT}${parent}/${packages}${suffix}`;
  });
}

function gameManifestInputs(workspaces: readonly Workspace[]): string[] {
  const marked = workspaces.filter(({ manifest }) => {
    const api = manifest['gameApi'];
    return (
      'game' in manifest ||
      'gameRegistry' in manifest ||
      (Array.isArray(api) && api.includes('game'))
    );
  });
  return inputsFor(marked, MANIFEST);
}

function storyInputs(workspaces: readonly Workspace[]): string[] {
  const clients = workspaces.filter(
    (pkg) =>
      workspaceCategory(pkg) === 'client' &&
      workspaceTier(pkg) !== 'apps' &&
      pkg.manifest['language'] === 'typescript'
  );
  return STORIES.flatMap((suffix) => {
    const glob = new Bun.Glob(suffix.slice(1));
    return inputsFor(
      clients.filter(
        ({ directory }) => !glob.scanSync({ cwd: directory }).next().done
      ),
      suffix
    );
  });
}

const MUTATION_APPS = new Set([
  '@apps/product-ts',
  '@apps/product-client-ts',
  '@apps/product-api-ts',
]);

function mutationInputs(workspaces: readonly Workspace[]): string[] {
  const files = new Bun.Glob(MUTATIONS.slice(1));
  return inputsFor(
    workspaces.filter((pkg) => {
      const product =
        workspaceTier(pkg) === 'product' &&
        workspaceCategory(pkg) !== 'harness';
      if (!product && !MUTATION_APPS.has(pkg.name)) return false;
      return [...files.scanSync({ cwd: pkg.directory })].some((file) =>
        /\b(?:defineMutation|implementMutation)\b/.test(
          readFileSync(join(pkg.directory, file), 'utf8')
        )
      );
    }),
    MUTATIONS
  );
}

type InputRule = {
  readonly name: string;
  readonly task: RegExp;
  readonly suffixes: readonly string[];
  readonly inputs: (workspaces: readonly Workspace[]) => readonly string[];
};

const RULES: readonly InputRule[] = [
  {
    name: '@apps/product-client-ts',
    task: /^test$/,
    suffixes: [MANIFEST],
    inputs: gameManifestInputs,
  },
  {
    name: '@libs/games-harness-ts',
    task: /^test(?:$|:contract(?:$|:))/,
    suffixes: [MANIFEST],
    inputs: gameManifestInputs,
  },
  {
    name: '@pkgs/ui-root-harness-ts',
    task: /^storybook:build$/,
    suffixes: STORIES,
    inputs: storyInputs,
  },
  {
    name: '@pkgs/sync-engine-harness-ts',
    task: /^test$/,
    suffixes: [MUTATIONS],
    inputs: mutationInputs,
  },
];

function rootInput(paths: readonly string[], suffix: string): string {
  const unique = [...new Set(paths)];
  const prefix = unique.length === 1 ? unique[0] : `{${unique.join(',')}}`;
  return `${TURBO_ROOT}${prefix}${suffix}`;
}

function repositoryInputRules(root: string): readonly InputRule[] {
  const globs = workspaceGlobs(root).filter((glob) => !glob.startsWith('!'));
  const packageGlobs = globs.filter((glob) => !glob.startsWith('apps/'));
  const legacy = packageGlobs.includes('libs/*');
  const suffix = legacy ? '-ts' : '';
  const catalogGlobs = legacy ? ['libs/*'] : packageGlobs;
  return [
    {
      name: '@pkgs/db-schema-root-harness-ts',
      task: /^test$/,
      suffixes: [TYPESCRIPT],
      inputs: () => [
        rootInput(
          globs.map((glob) => glob.split('/')[0] ?? ''),
          TYPESCRIPT
        ),
      ],
    },
    {
      name: '@libs/scenario-catalog-harness-ts',
      task: /^test$/,
      suffixes: [CATALOG, MANIFEST, SCENARIO_SOURCES],
      inputs: () => [
        rootInput(
          catalogGlobs.map((glob) => glob + '-scenarios-harness' + suffix),
          CATALOG
        ),
        rootInput(
          packageGlobs.map((glob) => glob + '-shared' + suffix),
          MANIFEST
        ),
        rootInput(globs, SCENARIO_SOURCES),
      ],
    },
  ];
}

function ownsInput(rule: InputRule, input: string): boolean {
  if (!input.startsWith(TURBO_ROOT)) return false;
  const path = input.slice(TURBO_ROOT.length);
  return rule.suffixes.some(
    (suffix) => path.length > suffix.length && path.endsWith(suffix)
  );
}

function applyRule(
  config: Record<string, unknown>,
  rule: InputRule,
  workspaces: readonly Workspace[]
): void {
  const tasks = config['tasks'];
  if (!isRecord(tasks))
    throw new Error(`${rule.name} needs a Turbo task table`);
  const generated = rule.inputs(workspaces).toSorted();
  const updated = { ...tasks };
  for (const [name, task] of Object.entries(tasks)) {
    if (!rule.task.test(name) || !isRecord(task)) continue;
    const previous = task['inputs'];
    if (
      !Array.isArray(previous) ||
      !previous.every((input) => typeof input === 'string')
    )
      throw new Error(`${rule.name}#${name} needs explicit Turbo inputs`);
    const retained = previous.filter((input) => !ownsInput(rule, input));
    updated[name] = { ...task, inputs: [...retained, ...generated] };
  }
  config['tasks'] = updated;
}

export function derivedTurboChanges(root: string): ReadonlyMap<string, string> {
  const workspaces = readWorkspaces(root);
  const changes = new Map<string, string>();
  for (const rule of [...RULES, ...repositoryInputRules(root)]) {
    const owner = workspaces.find(({ name }) => name === rule.name);
    if (!owner) continue;
    const file = join(owner.directory, 'turbo.json');
    const config = parseJson(readFileSync(file, 'utf8'), isRecord, file);
    const previous = JSON.stringify(config);
    applyRule(config, rule, workspaces);
    if (JSON.stringify(config) !== previous)
      changes.set(file, `${JSON.stringify(config, null, 2)}\n`);
  }
  return changes;
}

export function syncDerivedTurboInputs(root: string): number {
  const changes = derivedTurboChanges(root);
  for (const [file, text] of changes) writeFileSync(file, text);
  return changes.size;
}
