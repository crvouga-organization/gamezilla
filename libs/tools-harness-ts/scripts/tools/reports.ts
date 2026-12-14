import { artifact, report } from '../tool-reports';

export const mobileReadiness = report(
  'Mobile readiness',
  '<p>Check signing configuration and protected environments with the host GitHub account.</p>',
  () => [
    'bun',
    'libs/tools-harness-ts/scripts/mobile-release-status.ts',
    '--json',
    '--no-fail',
  ]
);

export const productionDiagnostics = report(
  'Production diagnostics',
  '<p>Read production observability data using the configured host credentials.</p>',
  () => [
    'bun',
    'libs/secrets-server-ts/scripts/obs.ts',
    'production-diagnostics',
  ],
  { reportExit: true }
);

export const infrastructureMap = report(
  'Infrastructure map',
  '<p>Review delivery workflows, services and infrastructure connections.</p>',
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
  '<p>Check the runtime import graph for cycles.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/verify-runtime-cycles.ts']
);

export const verificationEvidence = report(
  'Verification evidence',
  '<p>Collect current evidence against origin/main.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/proof-bundle.ts'],
  { file: '.cache/proof/manifest.json' }
);

export const conformance = report(
  'Conformance',
  '<p>Compare existing evidence with current specifications.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/conformance-report.ts'],
  { reportExit: true }
);

export const engineeringRules = report(
  'Engineering rules',
  '<p>Measure repository rule coverage.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/p10-coverage.ts', '--measure']
);

export const branchReview = report(
  'Branch review',
  '<p>Fetch and prune remote tracking references, then preview local cleanup. No local branches are deleted.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/git-hygiene.ts'],
  {
    agent: {
      inputs: {},
      writes:
        'Fetch and prune remote tracking references. Preview branch cleanup.',
    },
  }
);
