import type { PullRequest } from '@platform/factory-shared/merge-plan';

const NOW = Date.parse('2026-12-21T21:00:00Z');

function ago(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

export function request(
  id: number,
  change: Partial<PullRequest> = {}
): PullRequest {
  return {
    id: String(id),
    handle: `node-${id}`,
    title: `PR ${id}`,
    branch: `branch-${id}`,
    head: `head-${id}`,
    author: 'person',
    draft: false,
    autoMerge: true,
    held: false,
    integration: 'behind',
    checks: [{ name: 'verify', state: 'passed', startedAt: ago(90) }],
    commits: [{ at: ago(90), fromTrunk: false }],
    ...change,
  };
}
