import type { PullRequest } from '../domain/merge-queue';

export const NOW = Date.parse('2026-12-21T21:00:00Z');

export function ago(minutes: number): string {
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

export function running(
  turns: number,
  change: Partial<PullRequest> = {}
): Partial<PullRequest> {
  return {
    integration: 'blocked',
    checks: [{ name: 'verify', state: 'running', startedAt: ago(1) }],
    commits: Array.from({ length: turns }, (_, index) => ({
      at: ago(turns - index),
      fromTrunk: true,
    })),
    ...change,
  };
}
