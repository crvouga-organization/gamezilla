// @io-wall-ok filesystem

import { posix } from 'node:path';
import { UNIT_PART_TASKS } from './test-parts';

export const GATE_TEST_SCRIPTS = [
  'test',
  'test:contract',
  'test:spec',
  'test:integration',
] as const;

const POSIX_TEST_SCRIPT = 'test:posix';

const SPEC_RUNNER =
  'product/developer-tools/test-world-harness/scripts/test-spec.ts';
const HARNESS_DIR = 'tests/harness/';
const HARNESS_PRELOAD = '@product/test-world-harness/preload';

const BANNED_FLAGS: readonly { readonly flag: string; readonly why: string }[] =
  [
    {
      flag: '--pass-with-no-tests',
      why: 'a broken path filter would pass silently — drop the flag, and drop the script if the package has no tests',
    },
    {
      flag: '--rerun-each',
      why: 'reruns hide flakes — fix the flaky test',
    },
    {
      flag: '--retry',
      why: 'retries hide flakes — fix the flaky test',
    },
  ];

const TEST_FILE = /\.(test|spec)\.(ts|tsx)$/;
const SUITE_PREFIX = 'tests/';
const SUITE_SUFFIX = '.test.ts';
const SUITE_STEM = /^[\w-]+$/;
const EXPLORATORY_TOKEN = 'exploratory';

function isExploratoryTokenAt(stem: string, index: number): boolean {
  const end = index + EXPLORATORY_TOKEN.length;
  const validPrefix = index === 0 || (index >= 2 && stem[index - 1] === '-');
  const validSuffix =
    end === stem.length || (end + 2 <= stem.length && stem[end] === '-');
  return validPrefix && validSuffix;
}

function hasExploratoryToken(stem: string): boolean {
  let from = 0;
  for (let step = 0; step < stem.length; step += 1) {
    const index = stem.indexOf(EXPLORATORY_TOKEN, from);
    if (index === -1) return false;
    if (isExploratoryTokenAt(stem, index)) return true;
    from = index + EXPLORATORY_TOKEN.length;
  }
  return false;
}

function isUnitSuite(file: string): boolean {
  if (!file.startsWith(SUITE_PREFIX) || !file.endsWith(SUITE_SUFFIX)) {
    return false;
  }
  const stem = file.slice(SUITE_PREFIX.length, -SUITE_SUFFIX.length);
  if (stem === 'regression') return true;
  return SUITE_STEM.test(stem) && hasExploratoryToken(stem);
}

const NATIVE_RUNNERS = [
  'platform/build/workspace-cli-harness/scripts/swift-task.ts test',
  'platform/build/workspace-cli-harness/scripts/xcode-task.ts test',
] as const;
const NATIVE_TEST_FILE = /^tests\/.*\.swift$/;

type ParsedBunTest = {
  readonly filters: readonly string[];
  readonly ignores: readonly string[];
};

const FLAGS_WITH_VALUE = new Set([
  '--preload',
  '--tsconfig-override',
  '--timeout',
  '--conditions',
  '--reporter',
  '--reporter-outfile',
  '--test-name-pattern',
  '-t',
]);

function unquote(value: string): string {
  return value.replace(/^['"]|['"]$/g, '');
}

const ENV_ASSIGNMENT_TOKEN = /^[A-Za-z_][A-Za-z0-9_]*=/;

function parseBunTest(script: string): ParsedBunTest | null {
  const tokens = script.trim().split(/\s+/);
  const firstCommandToken = tokens.findIndex(
    (token) => !ENV_ASSIGNMENT_TOKEN.test(token)
  );
  const start = firstCommandToken === -1 ? tokens.length : firstCommandToken;
  if (tokens[start] !== 'bun' || tokens[start + 1] !== 'test') return null;
  const filters: string[] = [];
  const ignores: string[] = [];
  let skipValue = false;
  for (const token of tokens.slice(start + 2)) {
    if (skipValue) {
      skipValue = false;
    } else if (token.startsWith('--path-ignore-patterns=')) {
      ignores.push(unquote(token.slice('--path-ignore-patterns='.length)));
    } else if (FLAGS_WITH_VALUE.has(token)) {
      skipValue = true;
    } else if (!token.startsWith('-')) {
      filters.push(unquote(token).replace(/^\.\//, ''));
    }
  }
  return { filters, ignores };
}

function matchesFilter(file: string, filter: string): boolean {
  return filter.includes('*')
    ? new Bun.Glob(filter).match(file)
    : file.includes(filter);
}

function selectedFiles(
  parsed: ParsedBunTest,
  testFiles: readonly string[]
): readonly string[] {
  return testFiles.filter(
    (file) =>
      !parsed.ignores.some((glob) => new Bun.Glob(glob).match(file)) &&
      (parsed.filters.length === 0 ||
        parsed.filters.some((filter) => matchesFilter(file, filter)))
  );
}

const COMMAND_SEPARATOR = /(?<=\s)&&(?=\s)/;

export function splitCommands(script: string): readonly string[] {
  const parts = script.split(COMMAND_SEPARATOR);
  return parts.map((part, index) => {
    const start = index === 0 ? part : part.trimStart();
    return index === parts.length - 1 ? start : start.trimEnd();
  });
}

function chainedTests(
  commands: readonly string[],
  testFiles: readonly string[]
): readonly string[] | null {
  const files = new Set<string>();
  for (const command of commands) {
    const parsed = parseBunTest(command);
    if (parsed === null || /[;&|`$<>]/.test(command)) return null;
    const selected = selectedFiles(parsed, testFiles);
    if (selected.length === 0) return [];
    for (const file of selected) {
      if (files.has(file)) return null;
      files.add(file);
    }
  }
  return [...files];
}

function filesRunBy(
  script: string,
  testFiles: readonly string[]
): readonly string[] | null {
  const commands = splitCommands(script);
  if (commands.length > 1) return chainedTests(commands, testFiles);
  if (/[;&|]/.test(script)) return null;
  if (script.includes(SPEC_RUNNER)) {
    return testFiles.filter((file) => file.startsWith(HARNESS_DIR));
  }
  if (NATIVE_RUNNERS.some((runner) => script.endsWith(runner))) {
    return testFiles.filter((file) => NATIVE_TEST_FILE.test(file));
  }
  const parsed = parseBunTest(script);
  return parsed === null ? null : selectedFiles(parsed, testFiles);
}

const CONTRACT_PART_SCRIPT = /^test:contract:[0-4]$/;

function solidWithoutCompilerConfig(script: string, config: string): boolean {
  return (
    /(?:^|\s)bun\s/.test(script) &&
    script.includes('@platform/bun-test-solid-client/') &&
    /--tsconfig-override(?:=|\s+)(\S+)/.exec(script)?.[1] !== config
  );
}

function harnessWithoutTimeout(script: string): boolean {
  return (
    script.includes(HARNESS_PRELOAD) && !/--timeout(?:=|\s+)\d/.test(script)
  );
}

function scriptViolations(
  name: string,
  script: string,
  config: string
): string[] {
  const out: string[] = [];
  if (solidWithoutCompilerConfig(script, config))
    out.push(
      `"${name}" loads Solid without the canonical compiler config — add --tsconfig-override ${config} so isolated runs resolve the same workspace modules`
    );
  if (!name.startsWith('test')) return out;
  if (/(?:^|\s)(?:--only|--test-name-pattern|-t)(?:=|\s|$)/.test(script))
    out.push(
      '"' +
        name +
        '" filters individual tests and cannot prove full file execution'
    );
  if (SHARD_FLAG.test(script) && !UNIT_SHARDS.some((task) => name === task))
    out.push('Unexpected shard in ' + name);
  if (harnessWithoutTimeout(script))
    out.push(
      `"${name}" preloads ${HARNESS_PRELOAD} without --timeout: bun applies the preload's default timeout to the first test file only, so pass PRODUCT_HARNESS_TIMEOUT_MS (--timeout 240000)`
    );
  for (const { flag, why } of BANNED_FLAGS) {
    if (script.includes(flag)) out.push(`"${name}" uses ${flag}: ${why}`);
  }
  return out;
}

function gateScriptNames(
  scripts: Readonly<Record<string, string>>,
  dir?: string
): string[] {
  return [
    ...GATE_TEST_SCRIPTS,
    ...(dir === 'platform/build/workspace-cli-harness'
      ? ['verify:holdouts']
      : []),
    ...Object.keys(scripts).filter((name) => CONTRACT_PART_SCRIPT.test(name)),
    POSIX_TEST_SCRIPT,
  ];
}

function runsSpecs(script: string, specDomains: readonly string[]): boolean {
  return script.includes(SPEC_RUNNER) && specDomains.length > 0;
}

function rootRelativeRunner(script: string, dir: string): string {
  return script.replace(
    /^(bun run )((?:\.\.\/)+\S+)/,
    (_, command: string, runner: string) => command + posix.join(dir, runner)
  );
}

const UNIT_SHARDS = ['test', ...UNIT_PART_TASKS] as const;
const SHARD_FLAG = /(?:^|\s)--shard(?:=|\s)/;

function shardProblems(scripts: Readonly<Record<string, string>>): string[] {
  const primary = scripts['test'] ?? '';
  const extra = Object.keys(scripts).filter((name) =>
    /^test:unit:\d+$/.test(name)
  );
  if (!SHARD_FLAG.test(primary) && extra.length === 0) return [];
  const total = extra.length + 1;
  const expected = UNIT_SHARDS.slice(0, total);
  const template = primary.replace(
    `--shard=1/${total}`,
    `--shard=INDEX/${total}`
  );
  if (
    total >= 2 &&
    total <= UNIT_SHARDS.length &&
    template !== primary &&
    expected.every(
      (name, i) => scripts[name] === template.replace('INDEX', String(i + 1))
    )
  )
    return [];
  return [
    'Unit shards must match the scheduled tasks with identical file filters and distinct --shard indexes',
  ];
}

function suitesMissingFromUnitTests(
  scripts: Readonly<Record<string, string>>,
  testFiles: readonly string[]
): string[] {
  const reached = new Set(
    UNIT_SHARDS.flatMap(
      (name) => filesRunBy(scripts[name] ?? '', testFiles) ?? []
    )
  );
  return testFiles
    .filter((file) => isUnitSuite(file) && !reached.has(file))
    .map(
      (file) =>
        `${file} explores or guards the product but no unit shard runs it — include it in "test"`
    );
}

function gateViolations(
  input: {
    readonly dir?: string;
    readonly scripts: Readonly<Record<string, string>>;
    readonly specDomains?: readonly string[];
  },
  testFiles: readonly string[]
): { readonly problems: string[]; readonly reached: ReadonlySet<string> } {
  const problems = shardProblems(input.scripts);
  const reached = new Set<string>();
  for (const name of gateScriptNames(input.scripts, input.dir)) {
    const script = input.scripts[name];
    if (script === undefined) continue;
    const runner = input.dir ? rootRelativeRunner(script, input.dir) : script;
    const files = filesRunBy(runner, testFiles);
    if (files === null) {
      problems.push(
        `"${name}" is not \`bun test …\`, the harness spec runner or a native test runner, so which tests it runs cannot be verified`
      );
      continue;
    }
    if (files.length === 0 && !runsSpecs(runner, input.specDomains ?? [])) {
      problems.push(
        `"${name}" runs no test files — delete the script, or fix its path filter`
      );
    }
    for (const file of files) reached.add(file);
  }
  return { problems, reached };
}

export function testScriptViolations(input: {
  readonly dir?: string;
  readonly scripts: Readonly<Record<string, string>>;
  readonly files: readonly string[];
  readonly specDomains?: readonly string[];
}): readonly string[] {
  const config = posix.relative(input.dir ?? 'apps/app', 'tsconfig.json');
  const testFiles = input.files.filter(
    (file) =>
      (TEST_FILE.test(file) || NATIVE_TEST_FILE.test(file)) &&
      !file.startsWith('node_modules/')
  );
  const gate = gateViolations(input, testFiles);
  const orphans = testFiles.filter((file) => !gate.reached.has(file));
  return [
    ...Object.entries(input.scripts).flatMap(([name, script]) =>
      splitCommands(script).flatMap((command) =>
        scriptViolations(name, command, config)
      )
    ),
    ...gate.problems,
    ...suitesMissingFromUnitTests(input.scripts, testFiles),
    ...(orphans.length > 0
      ? [
          `test files no gate script runs (${[...GATE_TEST_SCRIPTS, POSIX_TEST_SCRIPT].join(', ')}) — they never execute:\n    ${orphans.join('\n    ')}`,
        ]
      : []),
  ];
}
