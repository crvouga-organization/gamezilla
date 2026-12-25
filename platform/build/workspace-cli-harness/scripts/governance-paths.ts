import { basename } from 'node:path';
import { reviewedFiles } from './governance-reviewed-files';

export const REQUIRED_GOVERNANCE_PATHS: readonly string[] = [
  ...reviewedFiles.keys(),
  'mise-tasks/ci-contracts',
  '.github/workflows/verify-pr.yml',
  '.github/workflows/ui-quality.yml',
  '.github/workflows/factory-scope.yml',
  '.github/workflows/deploy.yml',
  'platform/build/workspace-cli-harness/ci-budgets.json',
  'platform/build/workspace-cli-harness/scripts/ci-stage.ts',
  'platform/build/workspace-cli-harness/scripts/pr-selection.ts',
  'product/infrastructure/infra-shared/tofu/modules/repository/required-checks/factory-scope.json',
  'product/infrastructure/infra-shared/tofu/modules/repository/required-checks/verify-end.json',
];

const isReqCheck = (p: string): boolean =>
  p.includes('/required-checks/') && p.endsWith('.json');
const EXTRA_PROTECTED = ['pr-checks.yml', 'infra.yml', 'ci-failure-issues.yml'];
const isProtected = (p: string): boolean =>
  REQUIRED_GOVERNANCE_PATHS.includes(p) ||
  p === 'turbo.json' ||
  isReqCheck(p) ||
  EXTRA_PROTECTED.some((f) => p === `.github/workflows/${f}`);

export function isWatchedGovernanceFile(path: string): boolean {
  return (
    (isProtected(path) && !reviewedFiles.has(path)) ||
    (path.startsWith('.github/workflows/') && /\.ya?ml$/.test(path))
  );
}

export function missingGovernanceFile(
  path: string,
  destination: string | undefined,
  files: Readonly<Record<string, string | null>>
): string | undefined {
  if (!isProtected(path)) return undefined;
  if (!destination) return `${path} was deleted or could not be read`;
  if (
    isReqCheck(path) &&
    isReqCheck(destination) &&
    basename(path) === basename(destination) &&
    typeof files[destination] === 'string'
  )
    return undefined;
  return `${path} moved away from its governance path`;
}
