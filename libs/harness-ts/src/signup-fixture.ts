import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';

// Ordinary scenarios prefill a predictable actor name. First-run scenarios
// use the same provider flow without supplying a preferred handle.
const unclaimed = new WeakMap<Session, Set<string>>();
export function omitSignupName(session: Session, id: string) {
  const actors = unclaimed.get(session) ?? new Set<string>();
  actors.add(id);
  unclaimed.set(session, actors);
}
export function fixtureSignupName(session: Session, id: string) {
  return unclaimed.get(session)?.delete(id) ? '' : id;
}
