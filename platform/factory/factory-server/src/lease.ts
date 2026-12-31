import type { History } from './github';

export const lease = (run: string) => `<!-- agent-lease:${run} -->`;
export const LEASE_MS = 3_600_000;
export function current(notes: History, run: string, now: number) {
  const last = notes.at(-1);
  return (
    last?.body.startsWith(lease(run)) &&
    now - Date.parse(last.created_at) < LEASE_MS
  );
}
