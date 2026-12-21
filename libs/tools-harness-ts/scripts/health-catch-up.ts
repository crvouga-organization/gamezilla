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
    'per_page=100',
    '--jq',
    '.workflow_runs | map(select(.display_title != "Health · diagnostic")) ' +
      '| if any(.[]; .status != "completed") then "active" ' +
      'elif length == 0 then empty ' +
      'elif (.[0].created_at | type == "string" and test("^[0-9]")) then .[0].created_at ' +
      'else error("Invalid Health creation timestamp") end',
  ]).trim();
  if (newest === 'active') return 'Health is already under way on main.';
  if (newest !== '' && !Number.isFinite(Date.parse(newest)))
    throw new Error('Invalid Health creation timestamp');
  if (newest !== '' && nowMs - Date.parse(newest) < HEALTH_OVERDUE_AFTER_MS)
    return `Health last ran on main at ${newest}.`;
  gh(['api', '-X', 'POST', `${workflow}/dispatches`, '-f', 'ref=main']);
  return `Health is overdue on main (last run: ${newest || 'never'}), so it was dispatched.`;
}
