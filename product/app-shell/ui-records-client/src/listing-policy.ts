import type { VirtualListPanelPlace } from '@platform/ui-client/virtual-list';

type Purpose = 'inbox' | 'friends' | 'search' | 'activity' | 'records';
const estimates = {
  inbox: 72,
  friends: 56,
  search: 60,
  activity: 64,
  records: 68,
};
export function recordEstimate(purpose: Purpose) {
  return estimates[purpose];
}

export function membershipAt<T>(
  items: readonly T[],
  index: number,
  isRecord: (item: T) => boolean
): VirtualListPanelPlace {
  const record = (at: number) => {
    const value = items[at];
    return value !== undefined && isRecord(value);
  };
  if (!record(index)) return 'heading';
  return membership({ before: record(index - 1), after: record(index + 1) });
}

export function membership(neighbors: { before: boolean; after: boolean }) {
  if (!neighbors.before) return neighbors.after ? 'first' : 'only';
  return neighbors.after ? 'middle' : 'last';
}

export const publicationPolicy = {
  candidate: 'md',
  edition: 'xl',
  library: 'fill',
} as const;

export const libraryPlan = { attempts: 'rows', creations: 'cards' } as const;
