export const HEALTH_OVERDUE_AFTER_MS = 24 * 3_600_000;

const INCIDENT_RECHECK_AFTER_MS = 2 * 3_600_000;

type CatchUp = {
  readonly gh: (args: readonly string[]) => string;
  readonly repo: string;
  readonly nowMs: number;
};

function hasOpenIncident({ gh, repo }: CatchUp): boolean {
  const open = gh([
    'api',
    '-X',
    'GET',
    `repos/${repo}/issues`,
    '-f',
    'state=open',
    '-f',
    'labels=slo-failure',
    '-f',
    'per_page=1',
    '--jq',
    'length',
  ]).trim();
  return Number(open) > 0;
}

function releasedSince({ gh, repo }: CatchUp, sinceMs: number): boolean {
  const released = gh([
    'api',
    '-X',
    'GET',
    `repos/${repo}/actions/workflows/deploy.yml/runs`,
    '-f',
    'branch=main',
    '-f',
    'status=success',
    '-f',
    'per_page=1',
    '--jq',
    '.workflow_runs[0].updated_at // empty',
  ]).trim();
  if (released === '') return false;
  const releasedMs = Date.parse(released);
  if (!Number.isFinite(releasedMs))
    throw new Error('Invalid release timestamp');
  return releasedMs > sinceMs;
}

function repairsAwaitHealth(options: CatchUp, newest: string): boolean {
  const measuredMs = Date.parse(newest);
  return (
    options.nowMs - measuredMs >= INCIDENT_RECHECK_AFTER_MS &&
    hasOpenIncident(options) &&
    releasedSince(options, measuredMs)
  );
}

export function dispatchOverdueHealth(options: CatchUp): string {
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
  const overdue =
    newest === '' || nowMs - Date.parse(newest) >= HEALTH_OVERDUE_AFTER_MS;
  if (!overdue && !repairsAwaitHealth(options, newest))
    return `Health last ran on main at ${newest}.`;
  gh(['api', '-X', 'POST', `${workflow}/dispatches`, '-f', 'ref=main']);
  if (!overdue)
    return `SLO incidents are open and main was released after Health last ran at ${newest}, so it was dispatched.`;
  return `Health is overdue on main (last run: ${newest || 'never'}), so it was dispatched.`;
}
