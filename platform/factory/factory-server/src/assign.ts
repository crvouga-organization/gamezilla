import { jsonField } from '@platform/factory-shared/checked-shape';
import { failureSha } from './evidence';
import {
  type Api,
  coveredIssues,
  eligible,
  getIssue,
  type History,
  history,
  type Issue,
  issues,
  labelled,
} from './github';

import { LEASE_MS, lease } from './lease';

const hour = 3_600_000;
const MAX_TRIES = 3;
export function priority(issue: Issue, now: number) {
  const age = Math.max(0, now - Date.parse(issue.created_at));
  const tier =
    labelled(issue, 'priority:p0') ||
    (labelled(issue, 'bug') && labelled(issue, 'env:prd')) ||
    /^\[?((production|release|deploy)\b|CI\] (deploy|(?:verify-)?(?:production|release)|verify-recovery|repair-(?:production|rollback))\b)/i.test(
      issue.title
    )
      ? 0
      : labelled(issue, 'ci-failure')
        ? 1
        : 2;
  return tier * 24 * hour - age;
}
async function escalate(api: Api, id: number, reason: string) {
  await api(`issues/${id}/labels`, { labels: ['triage'] });
  await api(`issues/${id}/comments`, {
    body: `<!-- agent-escalated:${id} -->\n${reason} A maintainer can remove triage to retry.`,
  });
}
export async function pending(
  api: Api,
  issue: Issue,
  notes: History,
  now: number
) {
  const last = notes.at(-1);
  if (!last) return false;
  const fix = /^<!-- agent-fix:([a-f0-9]{40}) -->/.exec(last.body)?.[1];
  if (!fix) return false;
  const red = failureSha(issue);
  if (red === fix) return false;
  if (
    red &&
    jsonField(await api(`compare/${fix}...${red}?per_page=1`), 'status') ===
      'ahead'
  )
    return false;
  if (now - Date.parse(last.created_at) > 48 * hour) {
    await escalate(
      api,
      issue.number,
      'No new verification evidence for this fix after 48 hours. Please investigate the missing result.'
    );
  }
  return true;
}
export function expired(notes: History, now: number) {
  const last = notes.at(-1);
  return (
    last !== undefined &&
    (!last.body.startsWith('<!-- agent-lease:') ||
      now - Date.parse(last.created_at) >= LEASE_MS)
  );
}
function recoveringCancellation(issue: Issue, now: number) {
  return (
    labelled(issue, 'ci-failure') &&
    issue.title.endsWith(' · workflow execution') &&
    issue.body?.startsWith('`workflow execution` · cancelled') &&
    now - Date.parse(issue.updated_at ?? issue.created_at) < hour / 2
  );
}
async function available(api: Api, issue: Issue, notes: History, now: number) {
  if (
    labelled(issue, 'ci-failure') &&
    /^\[CI\] (agents|repair|ops-agent-assignment|repair-source)\.yml\b/.test(
      issue.title
    )
  ) {
    await escalate(
      api,
      issue.number,
      'Agent infrastructure requires a maintainer. Check the failed runner and inference or publication configuration.'
    );
    return false;
  }
  if (recoveringCancellation(issue, now)) return false;
  if (await pending(api, issue, notes, now)) return false;
  const count = notes
    .slice(
      notes.findLastIndex((n) => n.body.startsWith('<!-- agent-escalated:')) + 1
    )
    .filter((n) => /^<!-- agent-(failed|fix):/.test(n.body)).length;
  if (count >= MAX_TRIES) {
    await escalate(
      api,
      issue.number,
      'Three attempts could not resolve the issue. See earlier failure details.'
    );
    return false;
  }
  const fresh = await getIssue(api, issue.number);
  return (
    eligible(fresh) &&
    !labelled(fresh, 'claimed') &&
    !recoveringCancellation(fresh, now)
  );
}
async function activeCount(api: Api, now: number) {
  let active = 0;
  for (const item of await issues(api, 'claimed', 'all')) {
    if (item.pull_request) continue;
    const notes = await history(api, item.number);
    if (!notes.length) continue;
    if (expired(notes, now))
      await api(`issues/${item.number}/labels/claimed`, undefined, 'DELETE');
    else active++;
  }
  return active;
}
function behaviorReport(issue: Issue) {
  if (!labelled(issue, 'ci-failure')) return;
  return /^\[CI\] verify-behavioral-tests\.yml · Behavior \((\d+)\) \/ (Run the task graph$|Run export VERIFICATION_IMAGE\b)/.exec(
    issue.title
  );
}

function pendingCandidates(items: Issue[]) {
  const busy = new Set<string>();
  const current = new Set<string>();
  for (const item of items) {
    const report = behaviorReport(item);
    const shard = report?.[1];
    if (!shard || item.pull_request) continue;
    if (labelled(item, 'claimed') || item.assignees.length) busy.add(shard);
    if (report?.[2] === 'Run the task graph') current.add(shard);
  }
  return items.filter((item) => {
    if (!eligible(item) || labelled(item, 'claimed')) return false;
    const report = behaviorReport(item);
    const shard = report?.[1];
    if (!shard) return true;
    return (
      !busy.has(shard) &&
      (report?.[2] === 'Run the task graph' || !current.has(shard))
    );
  });
}

async function candidatesByPriority(api: Api, now: number) {
  const candidates = new Map<number, Issue>();
  for (const label of [
    'ci-failure',
    'agent-ready',
    'bug',
    'finding:unconfirmed',
  ]) {
    for (const issue of await issues(api, label))
      candidates.set(issue.number, issue);
  }
  return pendingCandidates([...candidates.values()]).sort(
    (a, b) => priority(a, now) - priority(b, now)
  );
}
export async function assign(
  api: Api,
  run: string,
  now: number,
  limit: number
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16)
    throw new Error('AGENT_CONCURRENCY must be 1 through 16');
  const active = await activeCount(api, now);
  const capacity = `Active leases before assignment ${active}. Worker limit ${limit}.`;
  if (active >= limit)
    return { selected: [], summary: `No free workers. ${capacity}` };
  const candidates = await candidatesByPriority(api, now);
  if (!candidates.length)
    return { selected: [], summary: `No eligible candidates. ${capacity}` };
  const covered = await coveredIssues(api);
  for (const issue of candidates) {
    const id = issue.number;
    if (covered.has(id)) continue;
    if (!(await available(api, issue, await history(api, id), now))) continue;
    await claim(api, id, run, now);
    return { selected: [id], summary: `Assigned issue #${id}. ${capacity}` };
  }
  return {
    selected: [],
    summary: `No repair ready after checking ${candidates.length} candidates for open PRs, verification and eligibility. ${capacity}`,
  };
}

async function claim(api: Api, id: number, run: string, now: number) {
  await api(`issues/${id}/comments`, {
    body: `${lease(run)}\nAssigned to Actions run ${run} until ${new Date(now + LEASE_MS).toISOString()}.`,
  });
  await api(`issues/${id}/labels`, { labels: ['claimed'] });
}
export async function assignCI(api: Api, run: string, now: number, id: number) {
  const issue = await getIssue(api, id);
  if (
    !eligible(issue) ||
    !labelled(issue, 'ci-failure') ||
    labelled(issue, 'claimed') ||
    (await coveredIssues(api)).has(id)
  )
    throw new Error(
      'CI repair requires one open, eligible and unclaimed CI failure'
    );
  await claim(api, id, run, now);
  return [id];
}
