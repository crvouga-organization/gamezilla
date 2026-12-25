import { artifact, report } from '../tool-reports';

export const mobileReadiness = report(
  'Mobile readiness',
  'Check signing configuration and protected environments with the host GitHub account.',
  () => [
    'bun',
    'libs/release-gate-harness-ts/scripts/mobile-release-status.ts',
    '--json',
    '--no-fail',
  ]
);

export const productionDiagnostics = report(
  'Production diagnostics',
  'Read production observability data using the configured host credentials.',
  () => [
    'bun',
    'libs/secrets-server-ts/scripts/obs.ts',
    'production-diagnostics',
  ],
  { reportExit: true }
);

export const infrastructureMap = report(
  'Infrastructure map',
  'Review delivery workflows, services and infrastructure connections.',
  () => [
    'bun',
    'libs/infra-report-shared-ts/scripts/render-infra-map.ts',
    '--overview',
  ]
);

export const unusedDependencies = artifact(
  'Unused dependencies',
  '.cache/architecture/unused.json',
  'bun run deps:unused'
);

export const testCoverage = artifact(
  'Test coverage',
  '.cache/coverage/summary.json',
  'bun run verify:coverage'
);

export const runtimeCycles = report(
  'Runtime cycles',
  'Check the runtime import graph for cycles.',
  () => ['bun', 'libs/tools-harness-ts/scripts/verify-runtime-cycles.ts']
);

export const verificationEvidence = report(
  'Verification evidence',
  'Collect current evidence against origin/main.',
  () => ['bun', 'libs/release-gate-harness-ts/scripts/proof-bundle.ts'],
  { file: '.cache/proof/manifest.json' }
);

export const conformance = report(
  'Conformance',
  'Compare existing evidence with current specifications.',
  () => ['bun', 'libs/release-gate-harness-ts/scripts/conformance-report.ts'],
  { reportExit: true }
);

export const engineeringRules = report(
  'Engineering rules',
  'Measure repository rule coverage.',
  () => ['bun', 'libs/tools-harness-ts/scripts/p10-coverage.ts', '--measure']
);

export const branchReview = report(
  'Branch review',
  'Fetch and prune remote tracking references, then preview local cleanup. No local branches are deleted.',
  () => ['bun', 'libs/tools-harness-ts/scripts/git-hygiene.ts'],
  {
    agent: {
      inputs: {},
      writes:
        'Fetch and prune remote tracking references. Preview branch cleanup.',
    },
  }
);
