import { assert } from '@platform/assert-shared/singleton';

export type WorkItem = {
  readonly id: string;
  readonly title: string;
  readonly body: string | null;
  readonly ready: boolean;
  readonly closes: boolean;
  readonly attempt?: number;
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
  | {
      readonly kind: 'triage';
      readonly job: Job;
      readonly reason: string;
      readonly final?: true;
    };
export type Coverage = { readonly covered: boolean; readonly owned?: string };

export const ITEM_ID = /^[\w.-]{1,64}$/;
export const MAX_ATTEMPTS = 3;
export const NOTE_LENGTH = 1500;
const KEY_LENGTH = 24;
const DIGEST_BYTES = 32;

export async function jobKey(item: WorkItem, base: string): Promise<string> {
  const text = JSON.stringify([
    base,
    item.title,
    item.body,
    item.closes ? 'Closes' : 'Refs',
    ...(item.attempt ? [item.attempt] : []),
  ]);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text)
  );
  assert.ok(digest.byteLength === DIGEST_BYTES, 'SHA-256 gives 32 bytes');
  return Array.from(new Uint8Array(digest, 0, DIGEST_BYTES), (byte) =>
    byte.toString(16).padStart(2, '0')
  )
    .join('')
    .slice(0, KEY_LENGTH);
}

export async function jobFor(item: WorkItem, base: string): Promise<Job> {
  return { item, base, key: await jobKey(item, base) };
}

export function reworded(before: WorkItem, after: WorkItem): boolean {
  return (
    before.id !== after.id ||
    before.title !== after.title ||
    before.closes !== after.closes
  );
}
