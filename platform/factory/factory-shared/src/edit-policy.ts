import { InvalidProposal } from './invalid-proposal';
import type { Change, WorkItem } from './work';

export const MAX_CHANGES = 12;
export const MAX_CONTENT = 100_000;

export type Allow = (path: string) => boolean;

export function isText(text: unknown): text is string {
  return typeof text === 'string' && !text.includes('\0');
}

export function validate(changes: readonly Change[], allow: Allow): void {
  if (
    !changes.length ||
    changes.length > MAX_CHANGES ||
    changes.some(
      (change) =>
        !allow(change.path) ||
        !change.content.trim() ||
        change.content.length > MAX_CONTENT ||
        !isText(change.content)
    )
  )
    throw new InvalidProposal('Invalid changes');
}

export function inReach({ title }: WorkItem, allow: Allow): boolean {
  const path = / at ([\w./-]+\.\w+)$/.exec(title)?.[1];
  return path === undefined || allow(path);
}
