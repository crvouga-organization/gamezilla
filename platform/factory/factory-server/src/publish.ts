import {
  arrayOf,
  checked,
  isSafeInteger,
  isString,
  jsonField,
  objectOf,
} from '@platform/factory-shared/checked-shape';
import {
  type Allow,
  restrictedEdit,
  validate,
} from '@platform/factory-shared/edit-policy';
import { plain } from '@platform/factory-shared/text';
import type { Change } from '@platform/factory-shared/work';
import {
  type Api,
  coveredIssues,
  eligible,
  getIssue,
  history,
  type Issue,
  labelled,
} from './github';
import { current } from './lease';

const objectSha = objectOf({ sha: isString });
const changesShape = arrayOf(objectOf({ path: isString, content: isString }));

type Request = {
  id: number;
  base: string;
  run: string;
  now: number;
  allow: Allow;
  onRejected?: (reason: 'review' | 'invalid') => void | Promise<void>;
  onMerged?: () => Promise<void>;
  original: (path: string) => Promise<string>;
};
async function merge(
  api: Api,
  { id, base, run }: Request,
  changes: readonly Change[]
) {
  const parent = checked(
    objectOf({ tree: objectSha }),
    await api(`git/commits/${base}`),
    'base'
  );
  const tree = checked(
    objectSha,
    await api('git/trees', {
      base_tree: parent.tree.sha,
      tree: changes.map(({ path, content }) => ({
        path,
        content,
        mode: '100644',
        type: 'blob',
      })),
    }),
    'tree'
  );
  const title = `Repair issue #${id}`;
  const commit = checked(
    objectSha,
    await api('git/commits', {
      message: title,
      tree: tree.sha,
      parents: [base],
    }),
    'commit'
  );
  const branch = `factory/issue-${id}-${run}`;
  await api('git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  const pr = checked(
    objectOf({ number: isSafeInteger }),
    await api('pulls', {
      title,
      head: branch,
      base: 'main',
      body: `Refs #${id}. Awaiting independent verification.`,
    }),
    'pull request'
  );
  const merged = await api(
    `pulls/${pr.number}/merge`,
    { sha: commit.sha, merge_method: 'squash' },
    'PUT'
  );
  if (jsonField(merged, 'merged') !== true)
    throw new Error(`Unable to merge #${pr.number}`);
  return { sha: checked(objectSha, merged, 'merge').sha, number: pr.number };
}
async function protectedPath(changes: readonly Change[], request: Request) {
  for (const change of changes) {
    if (restrictedEdit(change, await request.original(change.path)))
      return change.path;
  }
  return undefined;
}

function released(result: unknown, issue: Issue) {
  if (!eligible(issue))
    return 'Released because the issue is no longer eligible.';
  if (jsonField(result, 'skip') !== true) return;
  return jsonField(result, 'busy') === true
    ? 'Deferred because homelab inference was busy. No attempt charged.'
    : 'Released without a proposal. No attempt charged.';
}

async function referProtectedEdit(
  api: Api,
  path: string,
  request: Request,
  protectedFile: string
) {
  await api(`${path}/labels`, { labels: ['triage'] });
  await api(`${path}/comments`, {
    body: `<!-- agent-failed:${request.run} -->\nA maintainer must inspect changes to existing tests, contracts or diagnostic rules in ${protectedFile}.`,
  });
  await api(`${path}/labels/claimed`, undefined, 'DELETE');
  await request.onRejected?.('review');
  return 'Needs maintainer review for protected changes.';
}

async function recordRejection(
  api: Api,
  request: Request,
  reason: string,
  restricted: boolean
) {
  const path = `issues/${request.id}`;
  if (restricted) await api(`${path}/labels`, { labels: ['triage'] });
  await api(`${path}/comments`, {
    body: `<!-- agent-failed:${request.run} -->\nRepair attempt failed.\n\n    ${plain(reason, 600)}`,
  });
  await api(`${path}/labels/claimed`, undefined, 'DELETE');
  await request.onRejected?.(restricted ? 'review' : 'invalid');
  return restricted
    ? 'Needs maintainer review for a restricted path.'
    : 'No valid proposal. The failure is recorded on the issue.';
}

export async function publish(
  api: Api,
  writer: Api,
  request: Request,
  result: unknown
) {
  const { id, run, allow } = request;
  const issue = await getIssue(api, id);
  const path = `issues/${id}`;
  if (
    !labelled(issue, 'claimed') ||
    !current(await history(api, id), run, request.now)
  )
    return 'Skipped because the lease is no longer current.';
  const release = released(result, issue);
  if (release) {
    await api(`${path}/labels/claimed`, undefined, 'DELETE');
    return release;
  }
  const reason = jsonField(result, 'reason');
  if (typeof reason === 'string')
    return recordRejection(
      api,
      request,
      reason,
      jsonField(result, 'restricted') === true
    );
  const changes = checked(
    changesShape,
    jsonField(result, 'changes'),
    'changes'
  );
  validate(changes, allow);
  const protectedFile = await protectedPath(changes, request);
  if (protectedFile)
    return referProtectedEdit(api, path, request, protectedFile);
  if ((await coveredIssues(api)).has(id)) {
    await api(`${path}/labels/claimed`, undefined, 'DELETE');
    return 'Skipped because an open pull request already covers this issue.';
  }
  const fix = await merge(writer, request, changes);
  const outcome = `Merged PR #${fix.number}. Awaiting verification.`;
  const body = `<!-- agent-fix:${fix.sha} -->\n${outcome} Commit ${fix.sha}.`;
  await api(`${path}/comments`, { body });
  await api(`${path}/labels/claimed`, undefined, 'DELETE');
  if (labelled(issue, 'agent-ready'))
    await api(`${path}/labels/agent-ready`, undefined, 'DELETE');
  await request.onMerged?.();
  return outcome;
}
