import { reviewedFiles } from './governance-reviewed-files';

export const REQUIRED_GOVERNANCE_PATHS: readonly string[] = [
  ...reviewedFiles.keys(),
  'mise-tasks/ci-contracts',
  '.github/workflows/ui-quality.yml',
  '.github/workflows/deploy.yml',
  'platform/build/workspace-cli-harness/ci-budgets.json',
  'platform/build/workspace-cli-harness/scripts/ci-stage.ts',
  'platform/build/workspace-cli-harness/scripts/pr-selection.ts',
];

const EXTRA_PROTECTED = ['infra.yml', 'ci-failure-issues.yml'];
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
