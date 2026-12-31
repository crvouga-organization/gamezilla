import { createHash } from 'node:crypto';

export type WorkItem = {
  readonly id: string;
  readonly title: string;
  readonly body: string | null;
  readonly ready: boolean;
  readonly closes: boolean;
};
export type Change = { readonly path: string; readonly content: string };
export type Job = {
  readonly item: WorkItem;
  readonly base: string;
  readonly key: string;
};
export type Outcome =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saved'; readonly job: Job }
  | {
      readonly kind: 'proposal';
      readonly job: Job;
      readonly changes: readonly Change[];
    }
  | { readonly kind: 'triage'; readonly job: Job; readonly reason: string };
export type Coverage = { readonly covered: boolean; readonly owned?: string };

export const ITEM_ID = /^[\w.-]{1,64}$/;
const KEY_LENGTH = 24;

export function jobKey(item: WorkItem, base: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        base,
        item.title,
        item.body,
        item.closes ? 'Closes' : 'Refs',
      ])
    )
    .digest('hex')
    .slice(0, KEY_LENGTH);
}

export function jobFor(item: WorkItem, base: string): Job {
  return { item, base, key: jobKey(item, base) };
}

export function reworded(before: WorkItem, after: WorkItem): boolean {
  return (
    before.id !== after.id ||
    before.title !== after.title ||
    before.closes !== after.closes
  );
}
