import type { Run } from './workflow-evidence';

type Result = { job: string; reason: string; pass: boolean; key: string };

function plain(value: string) {
  return value
    .replace(/[^\p{L}\p{N} ._:,()/-]/gu, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 240);
}

function evidence(run: Run) {
  const link =
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/(?:runs\/\d+|workflows\/[\w.-]+\.ya?ml)$/.test(
      run.html_url
    );
  const label =
    run.event === 'schedule-watch'
      ? 'Schedule history'
      : 'Run ' + run.id + ', attempt ' + run.run_attempt;
  return (
    (link ? '[' + label + '](' + run.html_url + ')' : label) +
    ' · commit `' +
    plain(run.head_sha) +
    '`'
  );
}

function guidance(run: Run, job: string) {
  if (run.event === 'schedule-watch')
    return 'Check the workflow definition and compare its cron schedule with the latest scheduled run on main.';
  if (run.event === 'missing-observer')
    return 'Compare the source run with the downstream workflow trigger, branch filters and run history.';
  if (run.event.startsWith('completion-'))
    return 'Check pending jobs, runner availability and timeouts in the linked run.';
  if (job === 'workflow execution')
    return 'Inspect the run summary for startup, cancellation or workflow configuration errors.';
  return 'To reproduce, check out the reported commit and use the job’s setup, matrix values and failing step from the linked run. For production writes, inspect the logs and reproduce in isolation.';
}

export function issueReport(
  run: Run,
  result: Result,
  prior?: { state?: string; body: string | null }
) {
  const { job, reason, pass, key } = result;
  const text = prior?.state === 'closed' ? '' : (prior?.body ?? '');
  const first =
    text.match(/^First observed ([\dTZ:.+-]+)$/m)?.[1] ?? run.updated_at;
  const count = Number(text.match(/^Occurrences (\d+)$/m)?.[1] ?? 0);
  const file = run.path.split('/').at(-1) ?? run.path;
  const title = ('[CI] ' + plain(file) + ' · ' + plain(job)).slice(0, 220);
  const body = [
    'First observed ' + plain(first),
    'Occurrences ' + String(pass ? count : count + 1),
    (pass ? 'Verified recovery' : 'Latest failure') +
      ' ' +
      plain(run.updated_at) +
      ' · `' +
      plain(reason) +
      '`',
    'Workflow `' +
      plain(run.path) +
      '` · event `' +
      plain(run.event) +
      '` · job `' +
      plain(job) +
      '`',
    evidence(run),
    pass ? '' : guidance(run, job),
    '<!-- ci-result:' + key + ' ' + run.id + ' ' + run.run_attempt + ' -->',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { title, body };
}
