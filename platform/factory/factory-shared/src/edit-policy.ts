import { InvalidProposal } from './invalid-proposal';
import { isText } from './text';
import type { Change, WorkItem } from './work';

export const MAX_CHANGES = 12;
export const MAX_CONTENT = 100_000;

export type Allow = (path: string) => boolean;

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

const SUPPRESSION =
  /@ts-(?:ignore|nocheck|expect-error)|(?:biome-ignore|eslint-disable|oxlint-disable|istanbul ignore|c8 ignore)|\b(?:test|it|describe)\s*\.\s*(?:only|skip|todo|failing)|\bprocess\.exit\(0\)/;
const CONTRACT =
  /^(?:.*\b(?:assert(?:\.\w+)?|present|crash|console\.(?:warn|error))\s*\()[^;]*;/gm;

export function restrictedEdit(
  { path, content }: Change,
  before: string
): boolean {
  if (!/\.tsx?$/.test(path)) return false;
  if (
    /(?:\/tests?\/|\.(?:spec|test|checks)\.tsx?$)/.test(path) &&
    !content.startsWith(before)
  )
    return true;
  const original = new Set(before.split('\n'));
  if (
    content
      .split('\n')
      .some((line) => !original.has(line) && SUPPRESSION.test(line))
  )
    return true;
  const remaining = [...content.matchAll(CONTRACT)].map((m) => m[0]);
  for (const [call] of before.matchAll(CONTRACT)) {
    const found = remaining.indexOf(call);
    if (found === -1) return true;
    remaining.splice(found, 1);
  }
  return false;
}
