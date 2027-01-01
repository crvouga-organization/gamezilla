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
  run: string,
  protectedFile: string
) {
  await api(`${path}/labels`, { labels: ['triage'] });
  await api(`${path}/comments`, {
    body: `<!-- agent-failed:${run} -->\nA maintainer must inspect changes to existing tests, contracts or diagnostic rules in ${protectedFile}.`,
  });
  await api(`${path}/labels/claimed`, undefined, 'DELETE');
  return 'Needs maintainer review for protected changes.';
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
  let body: string;
  let outcome = 'No valid proposal. The failure is recorded on the issue.';
  if (typeof reason === 'string') {
    if (jsonField(result, 'restricted') === true) {
      await api(`${path}/labels`, { labels: ['triage'] });
      outcome = 'Needs maintainer review for a restricted path.';
    }
    body = `<!-- agent-failed:${run} -->\nRepair attempt failed.\n\n    ${plain(reason, 600)}`;
  } else {
    const changes = checked(
      changesShape,
      jsonField(result, 'changes'),
      'changes'
    );
    validate(changes, allow);
    const protectedFile = await protectedPath(changes, request);
    if (protectedFile) return referProtectedEdit(api, path, run, protectedFile);
    if ((await coveredIssues(api)).has(id)) {
      await api(`${path}/labels/claimed`, undefined, 'DELETE');
      return 'Skipped because an open pull request already covers this issue.';
    }
    const fix = await merge(writer, request, changes);
    outcome = `Merged PR #${fix.number}. Awaiting verification.`;
    body = `<!-- agent-fix:${fix.sha} -->\n${outcome} Commit ${fix.sha}.`;
  }
  await api(`${path}/comments`, { body });
  await api(`${path}/labels/claimed`, undefined, 'DELETE');
  if (typeof reason !== 'string') {
    if (labelled(issue, 'agent-ready'))
      await api(`${path}/labels/agent-ready`, undefined, 'DELETE');
    await request.onMerged?.();
  }
  return outcome;
}
