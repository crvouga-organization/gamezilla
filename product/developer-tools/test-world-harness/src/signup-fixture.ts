import type { Session } from '@platform/test-runtime-shared/runtime-types';

const unclaimed = new WeakMap<Session, Set<string>>();
export function omitSignupName(session: Session, id: string) {
  const actors = unclaimed.get(session) ?? new Set<string>();
  actors.add(id);
  unclaimed.set(session, actors);
}
export function fixtureSignupName(session: Session, id: string) {
  return unclaimed.get(session)?.delete(id) ? '' : id;
}
