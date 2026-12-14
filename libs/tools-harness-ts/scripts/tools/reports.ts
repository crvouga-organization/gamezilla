import { artifact, report } from '../tool-reports';

export const mobileReadiness = report('Mobile readiness', () => [
  'bun',
  'libs/tools-harness-ts/scripts/mobile-release-status.ts',
  '--json',
  '--no-fail',
]);

export const productionDiagnostics = report(
  'Production diagnostics',
  () => [
    'bun',
    'libs/secrets-server-ts/scripts/obs.ts',
    'production-diagnostics',
  ],
  { reportExit: true }
);

export const infrastructureMap = report('Infrastructure map', () => [
  'bun',
  'libs/infra-shared-ts/scripts/render-infra-map.ts',
  '--overview',
]);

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

export const runtimeCycles = report('Runtime cycles', () => [
  'bun',
  'libs/tools-harness-ts/scripts/verify-runtime-cycles.ts',
]);

export const verificationEvidence = report(
  'Verification evidence',
  () => ['bun', 'libs/tools-harness-ts/scripts/proof-bundle.ts'],
  { file: '.cache/proof/manifest.json' }
);

export const conformance = report(
  'Conformance',
  () => ['bun', 'libs/tools-harness-ts/scripts/conformance-report.ts'],
  { reportExit: true }
);

export const engineeringRules = report('Engineering rules', () => [
  'bun',
  'libs/tools-harness-ts/scripts/p10-coverage.ts',
  '--measure',
]);

export const branchReview = report(
  'Branch review',
  () => ['bun', 'libs/tools-harness-ts/scripts/git-hygiene.ts'],
  {
    agent: {
      inputs: {},
      writes:
        'Fetch and prune remote tracking references. Preview branch cleanup.',
    },
  }
);
