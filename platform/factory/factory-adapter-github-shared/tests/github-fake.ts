import type { GitHubApi, Variables } from '../src/api';
import type { GitHubConfig } from '../src/github-config';

export type Routes = {
  readonly rest?: (method: string, path: string, body: unknown) => unknown;
  readonly pages?: (path: string) => readonly unknown[];
  readonly graphql?: (query: string, variables: Variables) => unknown;
};

export const config: GitHubConfig = {
  trunk: 'main',
  branchPrefix: 'factory/issue-',
  labels: {
    ready: 'agent-ready',
    triage: 'triage',
    paused: 'factory-paused',
    held: 'do-not-merge',
    generated: 'agent-generated',
    keepsOpen: 'slo-failure',
    attempt: 'attempt-',
    blocked: ['claimed', 'do-not-merge', 'factory-paused'],
    priority: [['ci-failure'], ['bug-report', 'bug']],
  },
  workflows: { factory: 'factory.yml', monitors: 'monitors.yml' },
  recoveryTitle: 'Monitors · promotion recovery',
  enabledVariable: 'FACTORY_ENABLED',
  shownVariables: ['FACTORY_ENABLED', 'INFERENCE_'],
  pauseNote: 'Close this issue to resume.',
};

export const allow = (path: string): boolean =>
  /^docs\/[\w./-]+\.md$/.test(path);

export function fakeApi(routes: Routes) {
  const calls: string[] = [];
  const api: GitHubApi = {
    rest: async (method, path, body) => {
      calls.push(`${method} ${path}`);
      return routes.rest?.(method, path, body) ?? null;
    },
    pages: async (path) => {
      calls.push(`PAGES ${path}`);
      return routes.pages?.(path) ?? [];
    },
    graphql: async (query, variables) => {
      calls.push(`GRAPHQL ${query.slice(0, 8)}`);
      return routes.graphql?.(query, variables) ?? null;
    },
  };
  return { api, calls };
}

const ago = (minutes: number) =>
  new Date(Date.parse('2026-12-21T21:00:00Z') - minutes * 60_000).toISOString();

export function pullNode(number: number, change: Record<string, unknown> = {}) {
  return {
    state: 'OPEN',
    baseRefName: 'main',
    id: `node-${number}`,
    number,
    title: `PR ${number}`,
    body: '',
    headRefName: `branch-${number}`,
    headRefOid: `head-${number}`,
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BEHIND',
    isInMergeQueue: false,
    isMergeQueueEnabled: true,
    autoMergeRequest: { commitHeadline: null, commitBody: null },
    closingIssuesReferences: { totalCount: 0, nodes: [] },
    labels: { totalCount: 0, nodes: [] },
    history: {
      nodes: [
        { commit: { committedDate: ago(90), messageHeadline: 'fix: change' } },
      ],
    },
    tip: { nodes: [{ commit: { statusCheckRollup: rollup(1) } }] },
    ...change,
  };
}

export function rollup(
  totalCount: number,
  nodes: readonly unknown[] = [run()]
) {
  return { contexts: { totalCount, nodes } };
}

export function run(conclusion: string | null = 'SUCCESS', minutes = 90) {
  return {
    name: 'verify',
    conclusion,
    startedAt: ago(minutes),
    checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
  };
}

export function pullRequestPages(pages: readonly (readonly unknown[])[]) {
  return (query: string, variables: Variables) => {
    if (query.includes('pullRequest(number:')) {
      const found = pages
        .flat()
        .find(
          (node) => Reflect.get(Object(node), 'number') === variables['number']
        );
      return { repository: { pullRequest: found ?? null } };
    }
    const index = variables['after'] ? Number(variables['after']) : 0;
    const last = index >= pages.length - 1;
    return {
      repository: {
        pullRequests: {
          pageInfo: { hasNextPage: !last, endCursor: String(index + 1) },
          nodes: pages[index] ?? [],
        },
      },
    };
  };
}
