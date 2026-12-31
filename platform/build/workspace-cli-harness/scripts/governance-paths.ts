import { reviewedFiles } from './governance-reviewed-files';

const REQUIRED_GOVERNANCE_PATHS: readonly string[] = [
  ...reviewedFiles.keys(),
  'mise-tasks/ci-contracts',
  '.github/workflows/verify-ui-quality.yml',
  '.github/workflows/deploy-web.yml',
];

const EXTRA_PROTECTED = [
  'deploy-infrastructure.yml',
  'ops-failure-reconciliation.yml',
];
const isProtected = (p: string): boolean =>
  REQUIRED_GOVERNANCE_PATHS.includes(p) ||
  p === 'turbo.json' ||
  EXTRA_PROTECTED.some((f) => p === `.github/workflows/${f}`);

export function isWatchedGovernanceFile(path: string): boolean {
  return (
    (isProtected(path) && !reviewedFiles.has(path)) ||
    (path.startsWith('.github/workflows/') && /\.ya?ml$/.test(path))
  );
}

export function missingGovernanceFile(
  path: string,
  destination: string | undefined
): string | undefined {
  if (!isProtected(path)) return undefined;
  if (!destination) return `${path} was deleted or could not be read`;
  return `${path} moved away from its governance path`;
}

const RESTRICTED_PATHS: readonly string[] = [
  '.github/workflows/',
  '.github/actions/',
  '.gitguardian.yaml',
  '.gitleaks.toml',
  '.gitleaksignore',
  'bun.lock',
  'biome.json',
  'biome.shared.json',
  'oxlint.config.mts',
  'mise-tasks/',
  'mise.toml',
  'tsconfig.base.json',
  'turbo.json',
  'product/infrastructure/infra-cost-',
  'product/infrastructure/infra-report-',
  'product/infrastructure/infra-secrets-',
  'product/infrastructure/infra-server/',
  'product/infrastructure/infra-shared/',
  'platform/secrets/secret-',
  'platform/secrets/secrets-',
  'platform/build/srp-lint-harness/',
  'platform/build/workspace-cli-harness/',
  'product/developer-tools/release-gate-harness/',
  'workspace-tools.json',
];

export function isRestrictedGovernancePath(path: string): boolean {
  if (path.endsWith('.tf')) return true;
  return RESTRICTED_PATHS.some((entry) =>
    entry.endsWith('/') || entry.endsWith('-')
      ? path.startsWith(entry)
      : path === entry
  );
}
