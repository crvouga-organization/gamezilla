// @io-wall-ok clock
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import ts from 'typescript';
import {
  governanceInvariantViolations,
  reviewedFiles,
} from './governance-violations';
import { isRecord } from './json-narrow';
import {
  BLOCKING_WORKFLOWS,
  biomeViolations,
  dynamicLoads,
  oxlintViolations,
  P10_ENFORCEMENT_FILES,
  REQUIRED_COMPILER_OPTIONS,
  tsconfigViolations,
  wiringViolations,
  workflowViolations,
} from './p10-config-policy';
import { LINT_SUPPRESSIONS, P10_EXCEPTIONS } from './p10-policy';
import { trackedPaths } from './sync-agent-commands';
import { impactReport } from './verify-pr-preflight';

const ROOT = join(import.meta.dir, '../../..');

const files = trackedPaths(ROOT);
if (!files?.length) throw new Error('Could not inventory repository sources');

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

type Rules = Record<string, Record<string, unknown>>;

type BiomeConfig = {
  linter: { rules: Rules };
  overrides?: unknown[];
};

function isBiomeConfig(value: unknown): value is BiomeConfig {
  return typeof value === 'object' && value !== null && 'linter' in value;
}

function biomeConfig(): BiomeConfig {
  const parsed: unknown = JSON.parse(read('biome.json'));
  if (!isBiomeConfig(parsed))
    throw new Error('biome.json has an unexpected shape');
  return parsed;
}

function group(rules: Rules, name: string): Record<string, unknown> {
  const found = rules[name];
  if (found === undefined) throw new Error(`biome.json has no ${name} rules`);
  return found;
}

const COMPLIANT_BASE = JSON.stringify({
  compilerOptions: REQUIRED_COMPILER_OPTIONS,
});

test('the repository base configuration states every required compiler option', () => {
  expect(
    tsconfigViolations('tsconfig.base.json', read('tsconfig.base.json'))
  ).toEqual([]);
});

test('no tsconfig in the repository weakens the base', () => {
  const paths = files.filter((path) =>
    /(^|\/)tsconfig[^/]*[.]json$/.test(path)
  );
  expect(paths.length).toBeGreaterThan(100);
  const issues = [...new Set(paths)].flatMap((path) =>
    tsconfigViolations(path, read(path))
  );
  expect(issues).toEqual([]);
});

test('every workspace TypeScript input belongs to its own compiler project', () => {
  const paths = new Set(files);
  const sources = files.filter((path) =>
    /^(apps|libs|pkgs)\/[^/]+\/.+\.[cm]?tsx?$/.test(path)
  );
  const projects = new Map<string, Set<string>>();
  const missing: string[] = [];
  for (const source of sources) {
    const dir = source.split('/').slice(0, 2).join('/');
    if (!projects.has(dir)) {
      const preferred = dir + '/tsconfig.tc.json';
      const config = paths.has(preferred) ? preferred : dir + '/tsconfig.json';
      const result = ts.getParsedCommandLineOfConfigFile(
        join(ROOT, config),
        {},
        {
          ...ts.sys,
          onUnRecoverableConfigFileDiagnostic(d) {
            throw new Error(config + ' TS' + String(d.code));
          },
        }
      );
      if (!result || result.errors.length)
        throw new Error('Invalid compiler project ' + config);
      projects.set(dir, new Set(result.fileNames));
    }
    if (!projects.get(dir)?.has(ts.sys.resolvePath(join(ROOT, source))))
      missing.push(source);
  }
  expect(projects.size).toBeGreaterThan(300);
  expect(missing).toEqual([]);
}, 30000);

test('the base is rejected when it drops or flips a required option', () => {
  expect(tsconfigViolations('tsconfig.base.json', COMPLIANT_BASE)).toEqual([]);
  const dropped = JSON.stringify({ compilerOptions: { strict: true } });
  expect(
    tsconfigViolations('tsconfig.base.json', dropped).length
  ).toBeGreaterThan(5);
  const flipped = JSON.stringify({
    compilerOptions: { ...REQUIRED_COMPILER_OPTIONS, noUnusedLocals: false },
  });
  expect(tsconfigViolations('tsconfig.base.json', flipped)).toEqual([
    'tsconfig.base.json: compilerOptions.noUnusedLocals must be true',
  ]);
});

test('a package configuration may not weaken the base in any known way', () => {
  for (const weaker of [
    { strict: false },
    { noImplicitAny: false },
    { strictNullChecks: false },
    { strictBuiltinIteratorReturn: false },
    { noCheck: true },
    { strictNullChecks: null },
    { noImplicitAny: 'false' },
    { allowUnreachableCode: true },
    { noUncheckedIndexedAccess: false },
    { suppressImplicitAnyIndexErrors: true },
  ]) {
    const text = JSON.stringify({
      extends: '../../tsconfig.base.json',
      compilerOptions: weaker,
    });
    expect(tsconfigViolations('pkgs/a/tsconfig.tc.json', text).length).toBe(1);
  }
  for (const text of [
    '{}',
    '{',
    '{"extends":"./other.json"}',
    '{"extends":["../../tsconfig.base.json","./override.json"]}',
  ]) {
    expect(
      tsconfigViolations('pkgs/a/tsconfig.tc.json', text).length
    ).toBeGreaterThan(0);
  }
  const harmless = JSON.stringify({
    extends: '../../tsconfig.base.json',
    compilerOptions: { strict: true, types: [] },
  });
  expect(tsconfigViolations('pkgs/a/tsconfig.tc.json', harmless)).toEqual([]);
});

test('biome.json keeps its guards at error and its caps at or below the standard', () => {
  expect(biomeViolations(biomeConfig())).toEqual([]);
});

function loosened(change: (rules: Rules) => void) {
  const config = biomeConfig();
  change(config.linter.rules);
  return biomeViolations(config);
}

test('biome is rejected when a guard is downgraded or a cap is raised', () => {
  expect(
    loosened((rules) => {
      group(rules, 'suspicious')['noExplicitAny'] = 'warn';
    })
  ).toEqual([
    'biome.json: linter rule suspicious/noExplicitAny must be "error"',
  ]);
  expect(
    loosened((rules) => {
      delete group(rules, 'nursery')['noFloatingPromises'];
    }).length
  ).toBe(1);
  expect(
    loosened((rules) => {
      group(rules, 'complexity')['noExcessiveLinesPerFunction'] = {
        level: 'error',
        options: { max: 1, maxLines: 200 },
      };
    })
  ).toEqual(['biome.json: noExcessiveLinesPerFunction may not exceed 70']);
});

test('biome.json has no overrides, so every rule applies to every file', () => {
  expect(biomeViolations(biomeConfig())).toEqual([]);
  expect(
    biomeViolations({
      ...biomeConfig(),
      overrides: [
        {
          includes: ['**/tests/**'],
          linter: { rules: { suspicious: { noExplicitAny: 'off' } } },
        },
      ],
    })
  ).toEqual([
    'biome.json: overrides are not allowed; every rule applies to every file',
  ]);
});

test('oxlint denies warnings, reports unused suppressions and has no warning rules', () => {
  expect(oxlintViolations(read('oxlint.config.mts'))).toEqual([]);
  expect(
    oxlintViolations("export default { rules: { 'a/b': 'warn' } };").length
  ).toBe(4);
});

test('the blocking workflows contain no way for a failing step to pass', () => {
  const workflows = new Map(
    BLOCKING_WORKFLOWS.map((name) => [name, read(`.github/workflows/${name}`)])
  );
  expect(workflowViolations(workflows)).toEqual([]);
  const evasive = new Map(BLOCKING_WORKFLOWS.map((name) => [name, 'jobs: {}']));
  evasive.set('verify-pr.yml', '      - run: bun lint || true\n');
  evasive.set('deploy.yml', '        continue-on-error: true\n');
  expect(workflowViolations(evasive).length).toBe(2);
  expect(workflowViolations(new Map()).length).toBe(BLOCKING_WORKFLOWS.length);
});

test('every package lint and the root lint run the Power of 10, Design by Contract, and source comment checks', () => {
  expect(
    wiringViolations(read('libs/tools-harness-ts/scripts/lint-package.ts'))
  ).toEqual([]);
  expect(wiringViolations('export {};').length).toBe(4);
});

test('enforcement files exist', () => {
  for (const file of P10_ENFORCEMENT_FILES)
    expect(read(file).length).toBeGreaterThan(0);
});

test('every Power of 10 implementation file is listed as enforcement', () => {
  const implementation = files
    .filter(
      (path) =>
        path.startsWith('libs/tools-harness-ts/scripts/p10-') &&
        path.endsWith('.ts')
    )
    .filter((path) => !path.endsWith('.test.ts'))
    .sort();
  expect(
    [...P10_ENFORCEMENT_FILES]
      .filter((path) => path.includes('/scripts/p10-'))
      .sort()
  ).toEqual(implementation);
});

function missingTypeScriptInputs(
  root: string,
  tracked: ReadonlySet<string>
): string[] {
  const names = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  return names
    .split('\0')
    .filter(
      (path) =>
        /\.[cm]?tsx?$/.test(path) &&
        (!tracked.has(path) || !lstatSync(join(root, path)).isFile())
    );
}

test('every indexed TypeScript input is present and is a regular file', () => {
  const missing = missingTypeScriptInputs(ROOT, new Set(files));
  expect(missing).toEqual([]);
});

const cachedLibFiles = new Map<string, ts.SourceFile>();

function cachedHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  host.getSourceFile = (file, version, onError, fresh) => {
    if (!fresh && file.includes('/node_modules/')) {
      const hit = cachedLibFiles.get(file);
      if (hit) return hit;
      const loaded = readSource(file, version, onError, fresh);
      if (loaded) cachedLibFiles.set(file, loaded);
      return loaded;
    }
    return readSource(file, version, onError, fresh);
  };
  return host;
}

function diagnostics(paths: readonly string[]): string[] {
  const base: unknown = JSON.parse(read('tsconfig.base.json'));
  if (!isRecord(base) || !isRecord(base['compilerOptions']))
    throw new Error('Missing base options');
  const parsed = ts.convertCompilerOptionsFromJson(
    base['compilerOptions'],
    ROOT
  );
  if (parsed.errors.length) throw new Error('Invalid compiler options');
  const opts = { ...parsed.options, skipLibCheck: false, noCheck: false };
  const program = ts.createProgram([...paths], opts, cachedHost(opts));
  const fmt = (d: ts.Diagnostic) =>
    `TS${String(d.code)} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
  const global = [
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
  ].map(fmt);
  return global.concat(
    paths.flatMap((path) => {
      const input = program.getSourceFile(path);
      if (!input) throw new Error('Missing TypeScript input ' + path);
      return [
        ...program.getSyntacticDiagnostics(input),
        ...program.getSemanticDiagnostics(input),
      ].map((d) => `${path} ${fmt(d)}`);
    })
  );
}

test('root tools, configuration and audit scripts receive strict TypeScript checks', () => {
  const inputs = files
    .filter(
      (path) =>
        /\.[cm]?tsx?$/.test(path) && !/^(apps|libs|pkgs)\/[^/]+\//.test(path)
    )
    .map((path) => join(ROOT, path));
  expect(inputs).toContain(join(ROOT, 'oxlint.config.mts'));
  expect(diagnostics(inputs)).toEqual([]);
}, 30000);

test('every owned declaration receives semantic and syntactic checking', () => {
  const declarations = files.filter((path) => /\.d\.[cm]?ts$/.test(path));
  expect(declarations.length).toBeGreaterThan(0);
  expect(
    declarations.flatMap((path) => diagnostics([join(ROOT, path)]))
  ).toEqual([]);
}, 60000);

test('a declaration referring to an unknown type blocks verification', () => {
  const dir = mkdtempSync(join(tmpdir(), 'declaration-'));
  const path = join(dir, 'invalid.d.ts');
  writeFileSync(path, 'export declare const value: MissingType;');
  try {
    expect(diagnostics([path]).join(' ')).toContain('TS2304');
    const script = join(dir, 'bad.mts');
    expect(() => diagnostics([script])).toThrow('Missing TypeScript input');
    writeFileSync(script, 'export const x: number = "not a number";');
    expect(diagnostics([script]).join(' ')).toContain('TS2322');
  } finally {
    removeTree(dir);
  }
}, 15000);

test('source selection and analyzer switches are enforced', () => {
  const config = biomeConfig();
  expect(
    biomeViolations({ ...config, linter: { ...config.linter, enabled: false } })
  ).not.toEqual([]);
  expect(
    biomeViolations({ ...config, files: { includes: ['**', '!libs/**'] } })
  ).not.toEqual([]);
  expect(
    biomeViolations({ ...config, formatter: { enabled: false } })
  ).not.toEqual([]);
});

test('nonliteral loading is confined to owned harness globs and two browser loaders', () => {
  const source = files.filter((path) =>
    /^(?:apps|libs|pkgs)\/[^/]+\/src\/.+\.[cm]?[jt]sx?$/.test(path)
  );
  expect(
    source.flatMap((path) => dynamicLoads(path, read(path))).sort()
  ).toEqual([
    'libs/exploratory-self-test-harness-ts/src/mutant-pool.ts import(join(REPOSITORY, path))',
    'libs/harness-ts/src/spec-parameter-types.ts import(`./${file}`)',
    'libs/runtime-harness-ts/src/journeys.steps.ts import(`./${file}`)',
    'libs/scenario-catalog-harness-ts/src/load-targets.ts import(join(REPOSITORY, path))',
    'pkgs/sql-client-sqlite-root-client-ts/src/impl-sqlite-wasm.ts import(href)',
    'pkgs/ui-recovery-client-ts/src/opening.ts import(/* @vite-ignore */ url)',
  ]);
  const scan = (source: string) => dynamicLoads('file.ts', source);
  expect(
    scan(
      "import('literal'); require(name); import /* stage */ (path); (require)(id); require.resolve(file); module['require'](key); import.meta.resolve(src); import.meta.glob(patterns);"
    )
  ).toHaveLength(7);
  expect(
    scan(
      "const load=require; load(path); const resolve=require.resolve; const fn=module['require']; const bundle=import.meta.glob; const {require: pick}=module; (require satisfies T)(input); import {createRequire as make} from 'node:module';"
    )
  ).toHaveLength(7);
  expect(
    scan(
      "require('pkg'); module.require('pkg'); require.resolve('pkg'); import.meta.resolve('pkg');"
    )
  ).toEqual([]);
}, 30000);

test('reviewed source exceptions expire and cannot be duplicated or moved', () => {
  const active = LINT_SUPPRESSIONS.filter(
    ({ path }) =>
      !path.endsWith('/direction-pad/index.tsx') &&
      !path.endsWith('/trail-arena-input.tsx') &&
      !path.endsWith('/entry.tsx')
  );
  const expected = active.map(
    ({ path, rule }) => path + ' // oxlint-disable-next-line ' + rule
  );
  expected.push(
    'pkgs/bun-test-solid-client-ts/src/jest-dom.d.ts /* oxlint-disable typescript/consistent-type-definitions, typescript/no-empty-object-type */'
  );
  expected.push(
    'pkgs/sql-client-postgres-shared-ts/src/pg-types.ts // biome-ignore lint/suspicious/noExplicitAny'
  );
  const actual = files
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path))
    .flatMap((path) => {
      const matches = read(path).matchAll(
        /^\s*((?:\/\/|\/\*)\s*(?:oxlint-disable[^\n]*|biome-ignore [^:\n]*))/gm
      );
      return [...matches].map((match) => path + ' ' + match[1]);
    });
  expect(actual.sort()).toEqual(expected.sort());
  for (const item of [...active, ...P10_EXCEPTIONS])
    expect(item.reason.trim().length).toBeGreaterThan(12);
  expect(Date.now()).toBeLessThan(Date.parse('2027-03-19T00:00:00Z'));
}, 30000);

test('impact discovery follows cyclic imports to dependent tests and stops', async () => {
  const root = mkdtempSync(join(tmpdir(), 'impact-'));
  try {
    const pkg = 'libs/a-shared-ts';
    for (const base of ['apps', 'pkgs', pkg + '/src', pkg + '/tests'])
      mkdirSync(join(root, base), { recursive: true });
    const file = 'libs/a-shared-ts/src/value.ts';
    writeFileSync(join(root, file), "export * from './cycle';");
    const cycle = 'libs/a-shared-ts/src/cycle.ts';
    const spec = 'libs/a-shared-ts/tests/value.test.ts';
    writeFileSync(join(root, cycle), "export * from './value';");
    writeFileSync(join(root, spec), "import {value} from '../src/cycle';");
    const result = await impactReport([file], root);
    expect(result.files).toBe(3);
    expect(result.packages[0]?.tests).toEqual([spec]);
  } finally {
    removeTree(root);
  }
});

test('CI contracts and merge verdicts cannot silently drop critical coverage', () => {
  const contracts = 'mise-tasks/ci-contracts';
  const pr = '.github/workflows/verify-pr.yml';
  const queue = '.github/workflows/verify-merge-queue.yml';
  for (const [path, from, to] of [
    [
      pr,
      'run: bash mise-tasks/ci-contracts',
      'run: bash mise-tasks/ci-contracts\n        continue-on-error: true',
    ],
    [queue, '--critical', '--critical\n        if: false'],
    [queue, '--critical', '--critical\n        continue-on-error: true'],
    [
      queue,
      'name: Require full merge-queue verification verdict',
      'name: Require full merge-queue verification verdict\n        if: false',
    ],
    [
      queue,
      'VERIFY_RESULT: ${{ needs.verify.result }}',
      'VERIFY_RESULT: success',
    ],
    [queue, '- *merge-admission', '- name: ignored'],
    [queue, 'if: always()\n    runs-on', 'if: false\n    runs-on'],
    [
      queue,
      'name: verify:critical',
      'name: verify:critical\n    continue-on-error: true',
    ],
    [
      queue,
      'github.event.merge_group.base_sha',
      'github.event.merge_group.head_sha',
    ],
    [contracts, 'set -euo pipefail', 'set -uo pipefail'],
    [contracts, 'exec bun', 'exit 0\nexec bun'],
    [contracts, '--critical', '--critical || true'],
    [contracts, './verify-coverage.test.ts', './some.test.ts'],
    [pr, 'bash mise-tasks/ci-contracts', 'echo bash mise-tasks/ci-contracts'],
    [pr, '- *contracts', '- *preflight'],
    [queue, '--critical', '--critical || true'],
    [queue, 'needs.verify-critical.result', 'needs.verify.result'],
    [queue, '"$CRITICAL_RESULT" != "success"', 'false'],
    [queue, 'needs: [verify, verify-critical]', 'needs: [verify]'],
  ] as const) {
    const source = read(path);
    expect(governanceInvariantViolations({ [path]: source })).toEqual([]);
    expect(
      governanceInvariantViolations({ [path]: source.replace(from, to) })
        .length,
      from
    ).toBeGreaterThan(0);
  }
});

test('policy files require the same reviewed digests locally and on the base branch', () => {
  const base = read('.github/workflows/factory-scope.yml');
  const table =
    base.split('const reviewedFiles = new Map([')[1]?.split(']);')[0] ?? '';
  const rows = [...table.matchAll(/\['([^']+)', '([a-f0-9 ]+)'\]/g)];
  expect(rows.map(([, key, digest]) => [key, digest])).toEqual([
    ...reviewedFiles,
  ]);
  expect(reviewedFiles.size).toBeGreaterThanOrEqual(13);
  for (const [path] of reviewedFiles) {
    expect(governanceInvariantViolations({ [path]: read(path) })).toEqual([]);
    const changed = { [path]: read(path) + '\n' };
    expect(governanceInvariantViolations(changed).join(' ')).toContain(
      'policy digest'
    );
  }
});
