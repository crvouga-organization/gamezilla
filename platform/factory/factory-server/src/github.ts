// @io-wall-ok environment
import {
  arrayOf,
  checked,
  type GuardedType,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';

import { send } from './http-send';

export type Api = (
  path: string,
  body?: unknown,
  method?: string
) => Promise<unknown>;
export function github(token = process.env['GH_TOKEN']): Api {
  const repo = process.env['GITHUB_REPOSITORY'];
  if (!repo || !token) throw new Error('Missing repository or GitHub token');
  return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await send(
      `https://api.github.com/repos/${repo}/${path}`,
      {
        method,
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      30_000
    );
    if (!response.ok)
      throw new Error(`${method} ${path} returned ${response.status}`);
    return response.status === 204 ? undefined : response.json();
  };
}
const nullable = (x: unknown): x is string | null => x === null || isString(x);
const issueShape = objectOf({
  number: isSafeInteger,
  state: isString,
  title: isString,
  body: nullable,
  created_at: isString,
  assignees: arrayOf(objectOf({ login: isString })),
  labels: arrayOf(objectOf({ name: isString })),
  pull_request: optional(isAny),
});
export type Issue = GuardedType<typeof issueShape>;
export const getIssue = async (api: Api, id: number) =>
  checked(issueShape, await api(`issues/${id}`), 'issue');
export const labelled = (issue: Issue, label: string) =>
  issue.labels.some((l) => l.name === label);
export const eligible = (i: Issue) =>
  i.state === 'open' &&
  !i.pull_request &&
  i.assignees.length === 0 &&
  !(labelled(i, 'ci-failure') && i.title.endsWith(' · schedule')) &&
  ['ci-failure', 'agent-ready', 'bug'].some((l) => labelled(i, l)) &&
  ![
    'triage',
    'needs-human',
    'do-not-merge',
    'duplicate',
    'invalid',
    'wontfix',
  ].some((l) => labelled(i, l));

async function pages(api: Api, path: string) {
  const result: unknown[] = [];
  for (let page = 1; page <= 100; page++) {
    const rows = checked(
      arrayOf(isAny),
      await api(`${path}per_page=100&page=${page}`),
      'page'
    );
    result.push(...rows);
    if (rows.length < 100) return result;
  }
  throw new Error('GitHub issue pagination exceeded 100 pages');
}
export const issues = async (api: Api, label: string) =>
  checked(
    arrayOf(issueShape),
    await pages(api, `issues?state=open&labels=${label}&`),
    'issues'
  );
export async function coveredIssues(api: Api) {
  const pulls = checked(
    arrayOf(objectOf({ title: isString, body: nullable })),
    await pages(api, 'pulls?state=open&'),
    'open pull requests'
  );
  const covered = new Set<number>();
  for (const pull of pulls) {
    for (const match of (pull.title + '\n' + (pull.body ?? '')).matchAll(
      /#(\d+)\b/g
    ))
      covered.add(Number(match[1]));
  }
  return covered;
}

const comment = objectOf({
  body: isString,
  user: objectOf({ login: isString }),
  created_at: isString,
});
export async function history(api: Api, id: number) {
  return checked(
    arrayOf(comment),
    await pages(api, `issues/${id}/comments?`),
    'comments'
  ).filter(
    (c) =>
      c.user.login === 'github-actions[bot]' && c.body.startsWith('<!-- agent-')
  );
}

export type History = Awaited<ReturnType<typeof history>>;
export const resultMarker = (i: Issue) =>
  /<!-- ci-result:\S+ (\d+) (\d+)(?: ([a-f0-9]{40}|-) (?:\d+\.\d+|-))? -->/.exec(
    i.body ?? ''
  );
export const failureSha = (i: Issue) => {
  const sha = resultMarker(i)?.[3];
  if (sha) return sha === '-' ? undefined : sha;
  return (
    / · commit `([a-f0-9]{40})`/.exec(i.body ?? '')?.[1] ??
    /<!-- ci-failure:sha=([a-f0-9]{40}) -->/.exec(i.body ?? '')?.[1]
  );
};

export function context() {
  const id = Number(process.env['ISSUE']);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Error('Missing issue number');
  return { id, run: runId() };
}
export function runId() {
  const id = process.env['GITHUB_RUN_ID'];
  if (!id || !/^\d+$/.test(id)) throw new Error('Missing Actions run ID');
  return id;
}
