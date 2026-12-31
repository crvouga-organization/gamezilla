import type { PullRequest } from './overview';
import { matches } from './search';

export type PullRequestFilter =
  | 'all'
  | 'auto-merge'
  | 'manual'
  | 'factory'
  | 'person';
export type PullRequestCounts = Readonly<Record<PullRequestFilter, number>>;

const KEEPS: Readonly<
  Record<PullRequestFilter, (request: PullRequest) => boolean>
> = {
  all: () => true,
  'auto-merge': (request) => request.autoMerge,
  manual: (request) => !request.autoMerge,
  factory: (request) => request.author === 'factory',
  person: (request) => request.author === 'person',
};

export function filterPullRequests(
  requests: readonly PullRequest[] | undefined,
  filter: PullRequestFilter,
  query: string
): readonly PullRequest[] {
  return (requests ?? []).filter(
    (request) =>
      KEEPS[filter](request) &&
      matches(
        query,
        request.id,
        `#${request.id}`,
        request.title,
        request.branch
      )
  );
}

export function countPullRequests(
  requests: readonly PullRequest[] | undefined
): PullRequestCounts {
  const all = requests ?? [];
  const count = (filter: PullRequestFilter) => all.filter(KEEPS[filter]).length;
  return {
    all: all.length,
    'auto-merge': count('auto-merge'),
    manual: count('manual'),
    factory: count('factory'),
    person: count('person'),
  };
}
