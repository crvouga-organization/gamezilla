import type { Overview, PullRequest, Run, WorkItem } from '../src/overview';

export const run = (patch: Partial<Run> = {}): Run => ({
  id: 1,
  title: 'Factory · schedule',
  trigger: 'schedule',
  phase: 'done',
  outcome: 'success',
  createdAt: '2026-01-01T12:00:00Z',
  updatedAt: '2026-01-01T12:05:00Z',
  url: 'https://example.test/runs/1',
  ...patch,
});

export const request = (patch: Partial<PullRequest> = {}): PullRequest => ({
  id: '7',
  title: 'Fix the clock',
  url: 'https://example.test/pulls/7',
  branch: 'factory/item-3',
  createdAt: '2026-01-01T11:00:00Z',
  autoMerge: false,
  author: 'factory',
  ...patch,
});

export const item = (patch: Partial<WorkItem> = {}): WorkItem => ({
  id: '3',
  title: 'The clock drifts',
  url: 'https://example.test/items/3',
  createdAt: '2026-01-01T10:00:00Z',
  labels: [],
  ...patch,
});

export const overview = (patch: Partial<Overview> = {}): Overview => ({
  name: 'example/project',
  providers: { tracker: 'local' },
  links: { home: 'https://example.test' },
  fetchedAt: '2026-01-01T12:10:00Z',
  stale: false,
  errors: {},
  ...patch,
});
