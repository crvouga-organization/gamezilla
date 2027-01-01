import type { Model } from '@platform/factory-shared/agent-ports';
import { type Api, eligible, getIssue, type History, labelled } from './github';

export const lease = (run: string) => `<!-- agent-lease:${run} -->`;
export const LEASE_MS = 3_600_000;
export function current(notes: History, run: string, now: number) {
  const last = notes.at(-1);
  return (
    last?.body.startsWith(lease(run)) &&
    now - Date.parse(last.created_at) < LEASE_MS
  );
}

export class RepairReleased extends Error {}

export function whileClaimed(
  model: Model,
  api: Api,
  id: number,
  now: () => number
): Model {
  let checkAt = now() + 120_000;
  return async (messages) => {
    if (now() >= checkAt) {
      const issue = await getIssue(api, id);
      if (!eligible(issue) || !labelled(issue, 'claimed'))
        throw new RepairReleased();
      checkAt = now() + 120_000;
    }
    return model(messages);
  };
}
