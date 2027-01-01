import type { FactoryConfig } from '@platform/factory-server/factory-config';

const READABLE =
  /^(apps|product|platform|docs|\.github\/workflows)\/.+\.(tsx?|jsx?|mjs|css|html|md|ya?ml|json|toml|sql|feature|sh|tf|swift)$/;
const SANDBOX_DOCKERFILE = `FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
RUN apt-get update && apt-get install -y --no-install-recommends git libatomic1 ca-certificates && rm -rf /var/lib/apt/lists/*
`;
const isTest = (path: string): boolean => /\.test\.tsx?$/.test(path);
const quoted = (paths: readonly string[]): string =>
  paths.map((path) => `'${path}'`).join(' ');

export function allowed(path: string): boolean {
  return (
    /^(apps|product|platform|docs)\/[\w./-]+\.(tsx?|css|md)$/.test(path) &&
    !path.split('/').some((part) => !part || part.startsWith('.')) &&
    !/(?:^|\/)scripts\//.test(path) &&
    !/^(apps\/stack|platform\/(build|factory|secrets|std\/assert-shared)|product\/(infrastructure|developer-tools))\//.test(
      path
    )
  );
}

export const factoryConfig: FactoryConfig = {
  allow: allowed,
  searchRoots: [
    'mise-tasks/verify-source',
    'apps',
    'product',
    'platform',
    'docs',
    '.github/workflows',
  ],
  agent: {
    readable: (path) =>
      path === 'mise-tasks/verify-source' || READABLE.test(path),
    needsTest: (path) => /\.tsx?$/.test(path),
    isTest,
    testFile: '.test.ts',
    guideFile: 'AGENTS.md',
    findExample: 'pong',
    runExample: 'bun agent check --tests --path path/to/a.test.ts',
    scope:
      'You may read source and configuration under apps, product, platform and docs, and inspect workflow definitions and mise-tasks/verify-source. You may edit only ts, tsx, css and md there outside scripts, apps/stack and assertion libraries, and nothing in infrastructure, developer-tools, platform/build, platform/factory or secrets.',
    conventions:
      'Lint rejects type assertions (as, !, any), code comments, functions over 60 lines and test files over 500 lines. For exploratory findings, a reproduced failure does not identify the cause. Check the invariant and distinguish product behavior from simulator or generator errors. Skip if the evidence cannot establish the cause. In tests, build values that satisfy the real type or narrow the parameter type with Pick.',
  },
  sandbox: {
    image: 'factory-box',
    dockerfile: SANDBOX_DOCKERFILE,
    validate(paths) {
      const sources = paths.filter((path) => /\.tsx?$/.test(path));
      if (!sources.length) return;
      const tests = sources.filter(isTest);
      if (!tests.length) return 'echo "Missing regression test" >&2; exit 1';
      return [
        'set -euo pipefail',
        'declare -A checked=()',
        'for file in ' + quoted(sources) + '; do',
        '  dir=$(dirname "$file")',
        '  while [[ "$dir" != . && ! -f "$dir/package.json" ]]; do dir=$(dirname "$dir"); done',
        '  [[ "$dir" != . ]] || { echo "No package for $file" >&2; exit 1; }',
        '  if [[ -z "${checked[$dir]:-}" ]]; then',
        '    (cd "$dir" && bun run tc && bun run --if-present test)',
        '    checked[$dir]=1',
        '  fi',
        'done',
        'bun test ' + quoted(tests.map((path) => './' + path)),
      ].join('\n');
    },
    format(paths) {
      const styled = paths.filter((path) => /\.(tsx?|css)$/.test(path));
      return styled.length > 0
        ? `node_modules/.bin/biome check --write ${quoted(styled)}`
        : undefined;
    },
  },
};

export function ciRepairIssue(
  env: Readonly<Record<string, string | undefined>>
): number | undefined {
  const value = env['CI_REPAIR_ISSUE'];
  if (!value) return undefined;
  const owner = env['GITHUB_ACTOR'];
  const maintainers = env['CI_REPAIR_MAINTAINERS']
    ?.split(',')
    .map((login) => login.trim());
  if (
    env['GITHUB_EVENT_NAME'] !== 'workflow_dispatch' ||
    env['GITHUB_REF'] !== 'refs/heads/main' ||
    !owner ||
    owner !== env['GITHUB_TRIGGERING_ACTOR'] ||
    !maintainers?.includes(owner)
  )
    throw new Error(
      'CI repairs require a manual main dispatch by a configured maintainer'
    );
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Expected a positive CI issue number');
  return Number(value);
}

export function repairConfig(
  env: Readonly<Record<string, string | undefined>>
): FactoryConfig {
  const issue = ciRepairIssue(env);
  if (!issue) return factoryConfig;
  if (String(issue) !== env['ISSUE'])
    throw new Error('The repair does not match the authorized issue');
  return {
    ...factoryConfig,
    allow: (path) =>
      /^platform\/build\/workspace-cli-harness\/scripts\/(?:lint-package(?:-[a-z-]+)?|verify-(?:naming|package-names|runtime-cycles|source-comments|knip|browser-tasks)|workflow-(?:yaml|native|observability|run-names)|p10-(?:analyze|lint|loop-bounds|walk))(?:\.test)?\.ts$/.test(
        path
      ),
    agent: {
      ...factoryConfig.agent,
      scope:
        'CI tooling repair. Edit only lint-package, verification, workflow parser and P10 implementation modules and their tests in platform/build/workspace-cli-harness/scripts. Never edit workflow definitions, policies, secrets or worker code.',
    },
  };
}
