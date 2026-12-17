export const HEALTH_OVERDUE_AFTER_MS = 24 * 3_600_000;

export function dispatchOverdueHealth(options: {
  readonly gh: (args: readonly string[]) => string;
  readonly repo: string;
  readonly nowMs: number;
}): string {
  const { gh, repo, nowMs } = options;
  const workflow = `repos/${repo}/actions/workflows/health.yml`;
  const newest = gh([
    'api',
    '-X',
    'GET',
    `${workflow}/runs`,
    '-f',
    'branch=main',
    '-f',
    'per_page=1',
    '--jq',
    '.workflow_runs[].created_at',
  ]).trim();
  if (newest !== '' && nowMs - Date.parse(newest) < HEALTH_OVERDUE_AFTER_MS)
    return `Health last ran on main at ${newest}.`;
  gh(['api', '-X', 'POST', `${workflow}/dispatches`, '-f', 'ref=main']);
  return `Health is overdue on main (last run: ${newest || 'never'}), so it was dispatched.`;
}
