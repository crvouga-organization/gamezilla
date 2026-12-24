import {
  arrayOf,
  isBoolean,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
} from './checked-shape';

/**
 * Pause and resume the software factory.
 *
 * The factory's single kill switch is an open issue labeled `factory-paused`.
 * Dispatch, the merge lane, automated releases and infra applies all read it.
 * Pausing is therefore "open one such issue"; resuming is "close them all".
 *
 * A pause that only stops new work is not enough for a large refactor: a PR
 * that already has GitHub auto-merge armed still lands the moment its checks
 * pass. Pausing therefore also disarms auto-merge on open PRs, and the merge
 * lane re-arms or merges them after the pause ends.
 */
const PAUSE_LABEL = 'factory-paused';
const PAUSE_TITLE = 'Software factory paused';

type GhResult = { readonly ok: boolean; readonly text: string };
export type Gh = (args: readonly string[]) => GhResult;

type PauseIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
};

type ArmedPull = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
};

export type FactoryStatus = {
  readonly paused: boolean;
  readonly pauseIssues: readonly PauseIssue[];
  readonly armed: readonly ArmedPull[];
};

export type PauseOptions = {
  readonly reason: string;
  /** Disable auto-merge on open PRs so none lands during the pause. */
  readonly disarm: boolean;
  /** PR numbers whose auto-merge stays armed, such as the refactor PR. */
  readonly except: readonly number[];
  readonly nowIso: string;
};

export type PauseResult = {
  readonly issue: PauseIssue;
  readonly alreadyPaused: boolean;
  readonly disarmed: readonly number[];
  readonly failed: readonly string[];
};

export type ResumeResult = {
  readonly closed: readonly number[];
  readonly wasPaused: boolean;
};

const issueGuard = arrayOf(
  objectOf({ number: isSafeInteger, title: isString, url: isString })
);

const pullGuard = arrayOf(
  objectOf({
    number: isSafeInteger,
    title: isString,
    url: isString,
    isDraft: optional(isBoolean),
    autoMergeRequest: (value: unknown): value is unknown => value !== undefined,
  })
);

function run(gh: Gh, args: readonly string[]): string {
  const done = gh(args);
  if (!done.ok) throw new Error(`gh ${args[0]} failed: ${done.text.trim()}`);
  return done.text;
}

function listPauseIssues(repo: string, gh: Gh): readonly PauseIssue[] {
  const text = run(gh, [
    'issue',
    'list',
    '--repo',
    repo,
    '--state',
    'open',
    '--label',
    PAUSE_LABEL,
    '--limit',
    '100',
    '--json',
    'number,title,url',
  ]);
  return parseChecked(issueGuard, text, 'the factory-paused issue list');
}

function listArmed(repo: string, gh: Gh): readonly ArmedPull[] {
  const text = run(gh, [
    'pr',
    'list',
    '--repo',
    repo,
    '--state',
    'open',
    '--limit',
    '100',
    '--json',
    'number,title,url,autoMergeRequest',
  ]);
  return parseChecked(pullGuard, text, 'the open pull request list')
    .filter((pull) => pull.autoMergeRequest !== null)
    .map(({ number, title, url }) => ({ number, title, url }));
}

/** Fails closed: an unreadable answer throws instead of reporting "running". */
export function readStatus(repo: string, gh: Gh): FactoryStatus {
  const pauseIssues = listPauseIssues(repo, gh);
  return {
    paused: pauseIssues.length > 0,
    pauseIssues,
    armed: listArmed(repo, gh),
  };
}

function ensureLabel(repo: string, gh: Gh): void {
  const done = gh([
    'label',
    'create',
    PAUSE_LABEL,
    '--repo',
    repo,
    '--color',
    'b60205',
    '--description',
    'While any open issue has this label, factory workers claim nothing new',
  ]);
  if (!done.ok && !done.text.includes('already exists'))
    throw new Error(`gh label failed: ${done.text.trim()}`);
}

function pauseBody(options: PauseOptions): string {
  return [
    `Paused at ${options.nowIso}.`,
    '',
    `Reason: ${options.reason}`,
    '',
    'While this issue is open the factory dispatches no workers, its merge lane',
    'does nothing, and automated releases and infra applies are halted.',
    'Rollback and release recovery stay available.',
    '',
    'Resume with `bun run factory resume`, or close this issue.',
  ].join('\n');
}

function createPauseIssue(
  repo: string,
  gh: Gh,
  options: PauseOptions
): PauseIssue {
  ensureLabel(repo, gh);
  const url = run(gh, [
    'issue',
    'create',
    '--repo',
    repo,
    '--title',
    PAUSE_TITLE,
    '--label',
    PAUSE_LABEL,
    '--body',
    pauseBody(options),
  ]).trim();
  const number = Number(url.split('/').at(-1));
  if (!Number.isSafeInteger(number) || number < 1)
    throw new Error(`gh issue create returned an unexpected result: ${url}`);
  return { number, title: PAUSE_TITLE, url };
}

function disarmAll(
  repo: string,
  gh: Gh,
  options: PauseOptions
): Pick<PauseResult, 'disarmed' | 'failed'> {
  const disarmed: number[] = [];
  const failed: string[] = [];
  for (const pull of listArmed(repo, gh)) {
    if (options.except.includes(pull.number)) continue;
    const done = gh([
      'pr',
      'merge',
      String(pull.number),
      '--disable-auto',
      '--repo',
      repo,
    ]);
    if (done.ok) disarmed.push(pull.number);
    else failed.push(`#${pull.number}: ${done.text.trim()}`);
  }
  return { disarmed, failed };
}

function noteDisarmed(
  repo: string,
  gh: Gh,
  issue: PauseIssue,
  disarmed: readonly number[]
): void {
  if (disarmed.length === 0) return;
  const list = disarmed.map((n) => `#${n}`).join(', ');
  run(gh, [
    'issue',
    'comment',
    String(issue.number),
    '--repo',
    repo,
    '--body',
    `Auto-merge disabled on ${list}. The merge lane merges or re-arms them after resume.`,
  ]);
}

/**
 * Idempotent. The pause issue is created first so dispatch and the merge lane
 * stop before any PR is touched; disarming then closes the last way work lands.
 */
export function pauseFactory(
  repo: string,
  gh: Gh,
  options: PauseOptions
): PauseResult {
  const existing = listPauseIssues(repo, gh)[0];
  const issue = existing ?? createPauseIssue(repo, gh, options);
  if (!options.disarm)
    return { issue, alreadyPaused: !!existing, disarmed: [], failed: [] };
  const { disarmed, failed } = disarmAll(repo, gh, options);
  noteDisarmed(repo, gh, issue, disarmed);
  return { issue, alreadyPaused: !!existing, disarmed, failed };
}

/** Closes every open pause issue. Safe to run when nothing is paused. */
export function resumeFactory(
  repo: string,
  gh: Gh,
  nowIso: string
): ResumeResult {
  const issues = listPauseIssues(repo, gh);
  const closed: number[] = [];
  for (const issue of issues) {
    run(gh, [
      'issue',
      'close',
      String(issue.number),
      '--repo',
      repo,
      '--reason',
      'completed',
      '--comment',
      `Resumed at ${nowIso}.`,
    ]);
    closed.push(issue.number);
  }
  return { closed, wasPaused: issues.length > 0 };
}

export function describeStatus(status: FactoryStatus): string {
  const lines = [
    status.paused
      ? `PAUSED by ${status.pauseIssues.map((i) => `#${i.number} ${i.url}`).join(', ')}`
      : 'RUNNING (no open issue has the factory-paused label)',
  ];
  if (status.armed.length === 0) lines.push('No open PR has auto-merge armed.');
  else
    lines.push(
      `${status.armed.length} open PR(s) with auto-merge armed:`,
      ...status.armed.map((p) => `  #${p.number} ${p.title}`)
    );
  if (status.paused && status.armed.length > 0)
    lines.push('Armed PRs can still land while paused: run `pause` again.');
  return lines.join('\n');
}
