// @io-wall-ok process filesystem clock
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { feedbackMetrics } from './factory-feedback';
import { count, list, record, text } from './factory-samples';

const query = `query($owner:String!, $name:String!) {
 repository(owner:$owner,name:$name) {
  issues(last:50,labels:["bug-report"],orderBy:{field:CREATED_AT,direction:ASC}) {
   nodes { number createdAt state body
    timelineItems(last:1,itemTypes:[CLOSED_EVENT]) { nodes {
     ... on ClosedEvent { closer { ... on PullRequest {
      mergedAt baseRefName mergeCommit {oid} repository {nameWithOwner}
     } } }
    } }
   }
  }
 }
}`;

function merged(
  row: ReturnType<typeof record>,
  repo: string
): { mergedAtMs?: number; mergedRevision?: string } {
  if (row['state'] !== 'CLOSED') return {};
  const [event] = list(record(row['timelineItems'])['nodes']);
  const closer = event && record(event)['closer'];
  if (!closer) return {};
  const pr = record(closer);
  if (
    pr['baseRefName'] !== 'main' ||
    !pr['mergedAt'] ||
    record(pr['repository'])['nameWithOwner'] !== repo
  )
    return {};
  return {
    mergedAtMs: Date.parse(text(pr['mergedAt'])),
    ...(pr['mergeCommit']
      ? { mergedRevision: text(record(pr['mergeCommit'])['oid']) }
      : {}),
  };
}

export function feedbackIssue(value: unknown, repo: string) {
  const row = record(value);
  const body = String(row['body']);
  const marker =
    /^<!-- bug-report id=([0-9a-f-]{36}) reporter=([0-9a-f-]{36}) -->/i.exec(
      body
    );
  if (!marker) return null;
  const createdAtMs = Date.parse(text(row['createdAt']));
  const receipt =
    /^Bug report `([a-f0-9-]+)` from reporter `([a-f0-9-]+)` at (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\.$/.exec(
      body.trimEnd().split('\n').at(-1) ?? ''
    );
  const reportedAtMs =
    receipt && receipt[1] === marker[1] && receipt[2] === marker[2]
      ? Date.parse(receipt[3] ?? '')
      : Number.NaN;
  return {
    id: String(count(row['number'])),
    labels: ['bug-report'],
    createdAtMs,
    ...(reportedAtMs >= 0 && reportedAtMs <= createdAtMs
      ? { reportedAtMs }
      : {}),
    ...merged(row, repo),
  };
}

export function promotionTime(log: string, revision: string) {
  let smoked: { version: string; at: number } | undefined;
  for (const line of log.split(/\r?\n/)) {
    const smoke =
      /^(\S+) Version ([0-9a-f-]+) has 100% of traffic; smoke-checking\.$/.exec(
        line
      );
    if (smoke)
      smoked = { version: text(smoke[2]), at: Date.parse(text(smoke[1])) };
    const promoted =
      /^(\S+) Promoted ([a-f0-9]{40}) on \S+: version ([0-9a-f-]+) \(previous [^)]*\)(?:, sha256:[a-f0-9]{64})?\.$/.exec(
        line
      );
    if (
      promoted &&
      smoked &&
      promoted[2] === revision &&
      promoted[3] === smoked.version &&
      Date.parse(text(promoted[1])) >= smoked.at
    )
      return count(Date.parse(text(promoted[1])));
  }
  return null;
}

function api(path: string, ...args: string[]) {
  try {
    return execFileSync('gh', ['api', path, ...args], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (
      path.endsWith('/logs') &&
      error instanceof Error &&
      'stderr' in error &&
      /HTTP (404|410)\b/.test(String(error.stderr))
    )
      return '';
    throw new Error('Unable to read feedback evidence from GitHub');
  }
}

type Run = ReturnType<typeof record>;

function mainHistory() {
  try {
    return execFileSync(
      'git',
      [
        '--no-replace-objects',
        'log',
        '-51',
        '--first-parent',
        '--diff-merges=first-parent',
        '--format=%x00%H',
        '--no-notes',
        '--no-show-signature',
        '--no-renames',
        '--name-only',
        '-z',
        'refs/remotes/origin/main',
      ],
      {
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
  } catch {
    return '';
  }
}

function mainChanges(log: string) {
  if (!log.startsWith('\0') || !log.endsWith('\0')) return [];
  return log
    .slice(1, -1)
    .split('\0\0')
    .map((entry) => {
      const [sha, ...files] = entry.replace('\0\n', '\0').split('\0');
      return { sha: text(sha), files };
    });
}

function uniqueRuns(runs: Run[]) {
  const byRevision = new Map<string, Run | undefined>();
  for (const run of runs) {
    const sha = text(run['head_sha']);
    byRevision.set(sha, byRevision.has(sha) ? undefined : run);
  }
  return byRevision;
}

export function feedbackCandidates(
  runs: Run[],
  revisions: Set<string>,
  log: string
) {
  const byRevision = uniqueRuns(runs);
  const included = new Map<string, string[]>();
  let target: string | undefined;
  const changed = new Set<string>();
  for (const { sha, files } of mainChanges(log)) {
    const run = byRevision.get(sha);
    if (run?.['conclusion'] === 'success') {
      target = sha;
      changed.clear();
    } else if (run?.['conclusion'] !== 'failure') {
      target = undefined;
    } else if (
      target &&
      revisions.has(sha) &&
      files.length &&
      files.every((file) => !changed.has(file))
    ) {
      included.set(target, [...(included.get(target) ?? []), sha]);
    }
    for (const file of files) changed.add(file);
  }
  return Array.from(byRevision.values())
    .filter((run): run is Run => run?.['conclusion'] === 'success')
    .map((run) => ({
      run,
      includedRevisions: included.get(text(run['head_sha'])) ?? [],
    }))
    .filter(
      ({ run, includedRevisions }) =>
        revisions.has(text(run['head_sha'])) || includedRevisions.length > 0
    )
    .slice(0, 8);
}

function promotion(repo: string, run: Run, includedRevisions: string[]) {
  const id = count(run['id']);
  const revision = text(run['head_sha']);
  const jobs = record(JSON.parse(api(`repos/${repo}/actions/runs/${id}/jobs`)));
  const job = list(jobs['jobs'])
    .map(record)
    .find(
      (j) =>
        j['name'] === 'Promote release' &&
        j['conclusion'] === 'success' &&
        j['head_sha'] === revision
    );
  if (!job) return [];
  const log = api(
    `repos/${repo}/actions/jobs/${count(job['id'])}/logs`,
    '--allow-escape-sequences'
  );
  const validatedAtMs = promotionTime(log, revision);
  if (validatedAtMs === null) return [];
  return [
    {
      id: String(id),
      environment: 'production',
      conclusion: 'success',
      revision,
      validatedRevision: revision,
      validatedAtMs,
      includedRevisions,
    },
  ];
}

function collect(repo: string) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Expected owner/repo');
  const [owner, name] = repo.split('/');
  const result = api(
    'graphql',
    '-f',
    `query=${query}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '--jq',
    '.data.repository.issues.nodes'
  );
  const issues = list(JSON.parse(result))
    .map((i) => feedbackIssue(i, repo))
    .filter((issue) => issue !== null);
  const revisions = new Set(
    issues.flatMap((i) => (i.mergedRevision ? [i.mergedRevision] : []))
  );
  const history = revisions.size
    ? api(
        `repos/${repo}/actions/workflows/deploy-web.yml/runs?branch=main&event=push&per_page=50`,
        '--jq',
        '.workflow_runs'
      )
    : '[]';
  const releases = feedbackCandidates(
    list(JSON.parse(history)).map(record),
    revisions,
    revisions.size ? mainHistory() : ''
  ).flatMap(({ run, includedRevisions }) =>
    promotion(repo, run, includedRevisions)
  );
  const toMs = Date.now() + 1;
  return {
    issues,
    releases,
    fromMs: Math.min(
      toMs - 1,
      ...issues.map((i) => i.reportedAtMs ?? i.createdAtMs)
    ),
    toMs,
  };
}

if (import.meta.main) {
  const observation = collect(process.argv[2] ?? '');
  const metrics = feedbackMetrics(observation);
  const dir = join(
    findWorkspaceRoot(import.meta.dirname),
    '.cache/factory-metrics'
  );
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'feedback.json');
  const temporary = path + '.' + String(process.pid);
  writeFileSync(temporary, JSON.stringify(observation) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  renameReplacing(temporary, path);
  process.stdout.write(JSON.stringify(metrics) + '\n');
}
