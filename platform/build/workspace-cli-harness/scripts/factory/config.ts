import type { FactoryConfig } from '@platform/factory-server/factory-config';

const MINUTE = 60_000;
const READABLE =
  /^(apps|product|platform|docs)\/.+\.(tsx?|jsx?|mjs|css|html|md|ya?ml|json|toml|sql|feature|sh|tf|swift)$/;
const SANDBOX_DOCKERFILE = `FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
RUN apt-get update && apt-get install -y --no-install-recommends git libatomic1 ca-certificates && rm -rf /var/lib/apt/lists/*
`;
const NOTES = `In this repository:
  A pause also stops releases and infra applies. Rollback and release recovery stay available.
  Those workflows read the GitHub pause label themselves: a pause kept on another provider
  stops the factory but not them. On GitHub a pause is an open issue labelled factory-paused.
  The console UI is apps/factory-console. This configuration is
  platform/build/workspace-cli-harness/scripts/factory/config.ts.
Setup with GitHub:
  Secret FACTORY_GITHUB_TOKEN in the "factory" environment: a fine-grained token with write
  access to Contents, Issues, Pull requests and Workflows. Then set the repository variable
  FACTORY_ENABLED=true. Until then only the clock runs.
  The "factory-clock" environment needs a wait timer of 5 minutes: it paces the runs.
  The model settings are repository variables, and INFERENCE_TOKEN is a secret in "factory".`;
const PAUSE_NOTE = [
  'While this issue is open the factory dispatches no workers, its merge queue',
  'does nothing, and automated releases and infra applies are halted.',
  'Rollback and release recovery stay available.',
  '',
  'Resume with `bun run factory resume`, or close this issue.',
].join('\n');

const isTest = (path: string): boolean => /\.test\.tsx?$/.test(path);
const quoted = (paths: readonly string[]): string =>
  paths.map((path) => `'${path}'`).join(' ');

export function allowed(path: string): boolean {
  return (
    /^(apps|product|platform|docs)\/[\w./-]+\.(tsx?|css|md)$/.test(path) &&
    !path.split('/').some((part) => !part || part.startsWith('.')) &&
    !/^(platform\/(build|factory|secrets)|product\/(infrastructure|developer-tools))\//.test(
      path
    )
  );
}

export const factoryConfig: FactoryConfig = {
  command: 'bun run factory',
  notes: NOTES,
  allow: allowed,
  schedule: {
    pipeline: 'factory',
    periodic: [
      {
        pipeline: 'monitors',
        intervalMs: 15 * MINUTE,
        recovery: {
          after: 'release',
          withinMs: 30 * MINUTE,
          inputs: { recover_promotion: 'true' },
        },
      },
    ],
  },
  searchRoots: ['apps', 'product', 'platform', 'docs'],
  github: {
    trunk: 'main',
    branchPrefix: 'factory/issue-',
    labels: {
      ready: 'agent-ready',
      triage: 'triage',
      paused: 'factory-paused',
      held: 'do-not-merge',
      generated: 'agent-generated',
      keepsOpen: 'slo-failure',
      attempt: 'attempt-',
      blocked: [
        'claimed',
        'do-not-merge',
        'wontfix',
        'duplicate',
        'invalid',
        'question',
        'factory-paused',
      ],
      priority: [['ci-failure'], ['bug-report', 'bug']],
    },
    workflows: {
      factory: 'factory.yml',
      monitors: 'monitors.yml',
      release: 'deploy.yml',
    },
    recoveryTitle: 'Monitors · promotion recovery',
    enabledVariable: 'FACTORY_ENABLED',
    shownVariables: ['FACTORY_ENABLED', 'INFERENCE_'],
    pauseNote: PAUSE_NOTE,
  },
  agent: {
    readable: (path) => READABLE.test(path),
    needsTest: (path) => /\.tsx?$/.test(path),
    isTest,
    testFile: '.test.ts',
    guideFile: 'AGENTS.md',
    findExample: 'pong',
    runExample: 'bun agent check --tests --path path/to/a.test.ts',
    checks: 'lint, types and tests for the packages you changed',
    scope:
      'You may read source and configuration under apps, product, platform and docs. You may edit only ts, tsx, css and md there, and nothing in infrastructure, developer-tools, platform/build, platform/factory or secrets.',
    conventions:
      'Lint rejects type assertions (as, !, any), code comments, functions over 60 lines and test files over 500 lines. In tests, build values that satisfy the real type or narrow the parameter type with Pick.',
  },
  sandbox: {
    image: 'factory-box',
    dockerfile: SANDBOX_DOCKERFILE,
    format(paths) {
      const styled = paths.filter((path) => /\.(tsx?|css)$/.test(path));
      return styled.length > 0
        ? `node_modules/.bin/biome check --write ${quoted(styled)}`
        : undefined;
    },
    checks: (paths) => [
      'bun agent check',
      ...paths
        .filter(isTest)
        .map((path) => `bun agent check --tests --path '${path}'`),
    ],
  },
};
