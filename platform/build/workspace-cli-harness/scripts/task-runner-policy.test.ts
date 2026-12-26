import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  isString,
  objectOf,
  optional,
  parseChecked,
  recordOf,
} from './checked-shape';
import {
  packageScriptViolations,
  ROOT_TERMINAL_COMMANDS,
  rootScriptViolations,
  type TurboTasks,
  taskCachingViolations,
} from './task-runner-policy';
import { readTurboTasks } from './turbo-config';
import { repositoryWorkspace } from './workspace-model';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

const SCRIPTS_MANIFEST = objectOf({ scripts: optional(recordOf(isString)) });

function scriptsOf(path: string): Readonly<Record<string, string>> | undefined {
  return parseChecked(
    SCRIPTS_MANIFEST,
    readFileSync(join(REPO_ROOT, path), 'utf8'),
    path
  ).scripts;
}

function trackedFiles(paths: readonly string[]): string {
  return execFileSync('git', ['ls-files', '--', ...paths], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
}

const TOOL = { cache: false } as const;

const ROOT_TASKS: TurboTasks = {
  '//#task:report': TOOL,
  '//#ci:audit': { inputs: [], outputs: [] },
  '//#verify': { outputs: [] },
  '@product/app-shell-server#migrate': TOOL,
  lint: { inputs: [], outputs: [] },
};

const ROOT_SCRIPTS = Object.fromEntries(
  Object.keys(ROOT_TERMINAL_COMMANDS).map((name) => [name, `bun ${name}.ts`])
);

const root = (scripts: Record<string, string>) =>
  rootScriptViolations({
    scripts: { ...ROOT_SCRIPTS, ...scripts },
    tasks: ROOT_TASKS,
  });

describe('root scripts', () => {
  test('a command is a Turborepo run of its own task', () => {
    expect(
      root({
        report: 'turbo run //#task:report --',
        'task:report':
          'bun run product/developer-tools/release-gate-harness/scripts/report.ts',
        'ci:audit':
          'bun run platform/build/workspace-cli-harness/scripts/ci-audit.ts',
        'db:migrate':
          'SECRETS_ENV=dev bun run product/infrastructure/infra-secrets-server/scripts/secrets-run.ts -- turbo run @product/app-shell-server#migrate --only --',
        lint: 'bun run platform/build/workspace-cli-harness/scripts/turbo-ci-run.ts lint //#lint:root',
        verify: 'bun run lint',
      })
    ).toEqual([]);
  });

  test('a command that runs its program directly is refused', () => {
    expect(
      root({
        report:
          'bun run product/developer-tools/release-gate-harness/scripts/report.ts',
      })
    ).toEqual([expect.stringContaining('`report` runs outside Turborepo')]);
  });

  test('a launcher names tasks turbo.json declares', () => {
    expect(root({ report: 'turbo run //#task:missing --' })).toEqual([
      expect.stringContaining('which turbo.json does not declare'),
    ]);
  });

  test('a launcher is one turbo run, not a chain', () => {
    const [violation] = root({
      report: 'turbo run //#task:report && turbo run lint',
      'task:report':
        'bun run product/developer-tools/release-gate-harness/scripts/report.ts',
    });
    expect(violation).toContain('chains commands around turbo');
  });

  test("a command's body has a launcher that runs it", () => {
    expect(
      root({
        'task:report':
          'bun run product/developer-tools/release-gate-harness/scripts/report.ts',
      })
    ).toEqual([
      expect.stringContaining('`report` does not run `//#task:report`'),
    ]);
  });
});

describe('root scripts', () => {
  test('an alias never reaches past turbo to a task body', () => {
    expect(
      root({
        audit: 'bun run ci:audit',
        'ci:audit':
          'bun run platform/build/workspace-cli-harness/scripts/ci-audit.ts',
      })
    ).toEqual([expect.stringContaining('runs the task body `ci:audit`')]);
  });

  test('only Tools launches the browser dashboard', () => {
    expect(root({ duplicate: 'bun apps/tools.ts' })).toContainEqual(
      expect.stringContaining('duplicates the Tools launcher')
    );
    expect(root({ duplicate: 'bun run tools' })).toContainEqual(
      expect.stringContaining('duplicates the Tools launcher')
    );
  });

  test('a stale terminal exception is refused', () => {
    expect(
      rootScriptViolations({ scripts: {}, tasks: ROOT_TASKS })
    ).toHaveLength(Object.keys(ROOT_TERMINAL_COMMANDS).length);
  });
});

describe('package scripts', () => {
  const pkg = (scripts: Record<string, string>) =>
    packageScriptViolations({ pkg: 'product/play/example', scripts });

  test('a script body is one task', () => {
    expect(
      pkg({
        build: 'vite build && bun run scripts/build-sw.ts',
        test: 'bun test tests/a.test.ts',
        lint: 'bun run ../../platform/build/workspace-cli-harness/scripts/lint-package.ts',
      })
    ).toEqual([]);
  });

  test('a script never runs another script', () => {
    expect(pkg({ build: 'vite build', start: 'bun run build' })).toEqual([
      expect.stringContaining('`start` runs the script `build`'),
    ]);
    expect(pkg({ build: 'bun run --cwd ../.. i18n:compile' })).toEqual([
      expect.stringContaining('another package'),
    ]);
    expect(pkg({ build: 'bun run --filter @product/other build' })).toEqual([
      expect.stringContaining('another package'),
    ]);
  });

  test('a package-manager hook is not a dependency', () => {
    expect(pkg({ prebuild: 'echo', build: 'vite build' })).toEqual([
      expect.stringContaining('`prebuild` runs around `build`'),
    ]);
    expect(pkg({ prepack: 'bun run scripts/build.ts' })).toEqual([]);
  });

  test('processes side by side are tasks, not background jobs', () => {
    expect(pkg({ dev: 'vite & bun run scripts/api.ts & wait' })).toEqual([
      expect.stringContaining('backgrounds a process'),
    ]);
    expect(pkg({ dev: 'vite > out.log 2>&1' })).toEqual([]);
  });

  test('only the root starts turbo', () => {
    expect(pkg({ verify: 'turbo run lint' })).toEqual([
      expect.stringContaining('starts turbo'),
    ]);
  });
});

describe('package scripts run-flag scanning', () => {
  const pkg = (scripts: Record<string, string>) =>
    packageScriptViolations({ pkg: 'product/play/example', scripts });

  test('detects nested script calls across run flags and ignores file arguments', () => {
    expect(
      pkg({
        build: 'vite build',
        test: 'bun test',
        start: 'bun run --silent build && npm run --env-file .env test',
      })
    ).toEqual([
      expect.stringContaining('`start` runs the script `build`'),
      expect.stringContaining('`start` runs the script `test`'),
    ]);
    expect(
      pkg({
        build: 'vite build',
        start: 'bun run --env-file=.env --silent build extra',
      })
    ).toEqual([expect.stringContaining('`start` runs the script `build`')]);
    expect(
      pkg({
        build: 'vite build',
        start: 'bun run scripts/build.ts build && mybun run build',
      })
    ).toEqual([]);
  });

  test('stays linear on repeated dash and tab flag sequences', () => {
    const alert144 = `bun run ${'--\t-'.repeat(5000)} !`;
    const alert144Chained = `bun run ${'--\t-'.repeat(5000)} && bun run build`;
    const alert145 = `bun run ${' --\t--'.repeat(5000)} !`;
    const alert145CallingBuild = `bun run ${' --\t--'.repeat(5000)} build`;

    expect(pkg({ build: 'vite build', start: alert144 })).toEqual([]);
    expect(pkg({ build: 'vite build', start: alert144Chained })).toEqual([
      expect.stringContaining('`start` runs the script `build`'),
    ]);
    expect(pkg({ build: 'vite build', start: alert145 })).toEqual([]);
    expect(pkg({ build: 'vite build', start: alert145CallingBuild })).toEqual([
      expect.stringContaining('`start` runs the script `build`'),
    ]);
  });
});

function repositoryPackageScriptViolations(): string[] {
  return repositoryWorkspace(REPO_ROOT).packages.flatMap(({ dir }) =>
    packageScriptViolations({
      pkg: dir,
      scripts: scriptsOf(`${dir}/package.json`) ?? {},
    }).map((violation) => `${dir}: ${violation}`)
  );
}

describe('task caching', () => {
  test('a task is cached on purpose or not at all', () => {
    expect(
      taskCachingViolations({
        '//#task:report': { cache: false },
        '//#task:i18n:compile': { inputs: ['a.po'], outputs: ['a.ts'] },
        '//#verify': { outputs: [] },
      })
    ).toEqual([]);
    expect(taskCachingViolations({ build: { outputs: ['dist/**'] } })).toEqual([
      expect.stringContaining('`build` is cached without declaring its inputs'),
    ]);
    expect(taskCachingViolations({ build: {} })).toEqual([
      expect.stringContaining('inputs and outputs'),
    ]);
  });
});

describe('this repository', () => {
  const tasks = readTurboTasks(REPO_ROOT);
  const scripts = present(
    scriptsOf('package.json'),
    'root package.json scripts'
  );

  test('every root command goes through Turborepo', () => {
    expect(rootScriptViolations({ scripts, tasks })).toEqual([]);
    expect(taskCachingViolations(tasks)).toEqual([]);
  });

  test('no package script runs another script', () => {
    expect(repositoryPackageScriptViolations()).toEqual([]);
  });
});

describe('this repository', () => {
  const tasks = readTurboTasks(REPO_ROOT);
  const scripts = present(
    scriptsOf('package.json'),
    'root package.json scripts'
  );

  // regression: generated-source-tracked
  // regression: generated-source-script-typecheck
  test('generated source is ignored and rebuilt at install', () => {
    const ignored = readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8').split(
      '\n'
    );
    const outputs = [
      'platform/ui/ui-client/src/tokens.css',
      'platform/ui/ui-shared/src/token-names.ts',
    ];
    expect(trackedFiles(outputs)).toBe('');
    for (const output of outputs) expect(ignored).toContain(output);
    const trackedTheme = 'platform/ui/ui-client/src/theme.css';
    expect(tasks['//#task:tokens:generate']?.outputs).toContain(trackedTheme);
    expect(trackedFiles([trackedTheme])).toBe(trackedTheme);
    for (const id of ['//#task:tokens:generate', '//#task:sounds:generate']) {
      expect(scripts['generate']?.split(' ')).toContain(id);
      for (const output of tasks[id]?.outputs ?? []) {
        if (output !== trackedTheme) expect(ignored).toContain(output);
      }
    }
  });

  test('files generated at install are cached by what they are made from', () => {
    expect(scripts['generate']).toBe(
      'bun --preload ./product/developer-tools/release-gate-harness/scripts/generation-identity.ts node_modules/turbo/bin/turbo run //#task:tokens:generate //#task:sounds:generate @platform/object-store-s3-server#generate:browser @product/infra-report-shared#generate:infra-map //#task:i18n:compile //#task:spec:catalog //#task:spec:inputs @product/release-gate-harness#generate:brand-artifacts @product/infra-observability-server#generate:slo'
    );
    for (const id of [
      '//#task:tokens:generate',
      '@platform/object-store-s3-server#generate:browser',
      '@product/infra-report-shared#generate:infra-map',
      '@product/release-gate-harness#generate:brand-artifacts',
      '@product/infra-observability-server#generate:slo',
      '//#task:i18n:compile',
      '//#task:spec:catalog',
      '//#task:spec:inputs',
    ]) {
      expect(tasks[id]?.cache).toBeUndefined();
      expect(tasks[id]?.inputs?.length).toBeGreaterThan(0);
      expect(tasks[id]?.outputs?.length).toBeGreaterThan(0);
    }
    expect(tasks['//#task:sounds:generate']?.cache).toBeUndefined();
    expect(tasks['//#task:sounds:generate']?.inputs?.length).toBeGreaterThan(0);
    expect(tasks['//#task:sounds:generate']?.outputs).toEqual([]);
  });
});

// regression: identity-agent-settings-cache
test('local agent settings are generated without caching user-authored entries', () => {
  const tasks = readTurboTasks(REPO_ROOT);
  expect(
    tasks['@product/release-gate-harness#generate:identity-agents']?.cache
  ).toBe(false);
  expect(
    tasks['@product/release-gate-harness#generate:identity-agents']?.outputs ??
      []
  ).toEqual([]);
});
