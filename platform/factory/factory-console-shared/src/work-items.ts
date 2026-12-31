import type { WorkItem } from './overview';
import { matches } from './search';

export type WorkItemFacts = {
  readonly priority: string | undefined;
  readonly tags: readonly string[];
};

const PRIORITY = /^(?:priority:)?(p[0-9])$/i;

export function workItemFacts(item: WorkItem): WorkItemFacts {
  const labels = item.labels.map((label) => label.trim()).filter(Boolean);
  const priority = labels
    .map((label) => PRIORITY.exec(label)?.[1])
    .find((match) => match !== undefined);
  return {
    priority: priority?.toUpperCase(),
    tags: labels.filter((label) => !PRIORITY.test(label)),
  };
}

function order(item: WorkItem): number {
  const number = Number(item.id);
  return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
}

export function oldestFirst(
  items: readonly WorkItem[] | undefined
): readonly WorkItem[] {
  return [...(items ?? [])].sort((a, b) => order(a) - order(b));
}

export function filterWorkItems(
  items: readonly WorkItem[] | undefined,
  query: string
): readonly WorkItem[] {
  return (items ?? []).filter((item) =>
    matches(query, item.id, `#${item.id}`, item.title, ...item.labels)
  );
}
