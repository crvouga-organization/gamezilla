export const EXPLORATION_OVERDUE_AFTER_MS = 3 * 3_600_000;

type CatchUp = {
  readonly gh: (args: readonly string[]) => string;
  readonly repo: string;
  readonly nowMs: number;
  readonly paused: boolean;
};

export function dispatchOverdueExploration(options: CatchUp): string {
  const { gh, repo, nowMs, paused } = options;
  if (paused) return 'Exploratory Testing is paused.';
  const workflow = `repos/${repo}/actions/workflows/exploratory-testing.yml`;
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
    '.workflow_runs | if any(.[]; .status != "completed") then "active" ' +
      'elif length == 0 then empty ' +
      'elif (.[0].created_at | type == "string" and test("^[0-9]")) then .[0].created_at ' +
      'else error("Invalid Exploratory Testing creation timestamp") end',
  ]).trim();
  if (newest === 'active')
    return 'Exploratory Testing is already under way on main.';
  if (newest !== '' && !Number.isFinite(Date.parse(newest)))
    throw new Error('Invalid Exploratory Testing creation timestamp');
  const overdue =
    newest === '' || nowMs - Date.parse(newest) >= EXPLORATION_OVERDUE_AFTER_MS;
  if (!overdue) return `Exploratory Testing last ran on main at ${newest}.`;
  gh(['api', '-X', 'POST', `${workflow}/dispatches`, '-f', 'ref=main']);
  return `Exploratory Testing is overdue on main (last run: ${newest || 'never'}), so it was dispatched.`;
}
