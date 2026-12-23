import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { StatusResult } from '@pkgs/matchmaking-root-shared-ts/types';
import type { MatchmakingWorld } from './matchmaking-world';
import { serverAt } from './matchmaking-world';

export function pairAllowed(
  s: MatchmakingWorld,
  ownerA: string,
  ownerB: string
): Promise<boolean> {
  return s.mm.canPair(ownerA, ownerB);
}

export function privateStatus(
  s: MatchmakingWorld,
  ownerId: string,
  participantId: string
) {
  return s.mm.status(ownerId, participantId);
}

export function replicaIds(s: MatchmakingWorld): number[] {
  return s.replicas.map((_, index) => index);
}

export function participantIds(s: MatchmakingWorld): Record<string, string> {
  return Object.fromEntries(s.refs);
}

export async function statusById(
  s: MatchmakingWorld,
  participantId: string,
  server = 0
) {
  const owner =
    s.ledger.waits.get(participantId)?.wait.person ?? 'unknown-owner';
  return serverAt(s, server).status(owner, participantId);
}

export async function statusOf(s: MatchmakingWorld, ref: string, server = 0) {
  const id = s.refs.get(ref);
  return id === undefined ? null : statusById(s, id, server);
}

export async function statusAcrossReplicas(
  s: MatchmakingWorld,
  participantId: string
) {
  const results: Record<string, StatusResult | null> = {};
  for (const [index, { id }] of s.replicas.entries())
    results[id] = await statusById(s, participantId, index);
  return results;
}

export function lastBegin(s: MatchmakingWorld) {
  return s.last.begin;
}
export function lastOffline(s: MatchmakingWorld) {
  return s.last.offline;
}

export function lastLeave(s: MatchmakingWorld, person: string) {
  if (person !== s.last.leavePerson)
    throw new Error(`No leave result for ${person}`);
  return s.last.leave;
}

export function lastUpdate(s: MatchmakingWorld, person: string) {
  if (person !== s.last.updatePerson)
    throw new Error(`No update result for ${person}`);
  return s.last.update;
}

export function lastHttp(s: MatchmakingWorld) {
  return s.last.http;
}

export async function assertReplicaAgreement(
  world: MatchmakingWorld
): Promise<void> {
  assert.positive(
    world.replicas.length,
    'matchmaking runs on at least one server'
  );
  if (world.replicas.length === 1) return;
  const people = new Set<string>();
  for (const { wait } of world.ledger.waits.values()) {
    people.add(wait.person);
    const answers = await statusAcrossReplicas(world, wait.id);
    const first = JSON.stringify(Object.values(answers)[0]);
    for (const [id, answer] of Object.entries(answers)) {
      if (JSON.stringify(answer) !== first)
        throw new Error(
          `matchmaking.replica-diverge: ${id} disagrees about ${wait.id}`
        );
    }
  }
  for (const person of people) {
    const first = await world.mm.current(person);
    for (const { id, mm } of world.replicas.slice(1)) {
      if (JSON.stringify(await mm.current(person)) !== JSON.stringify(first))
        throw new Error(
          `matchmaking.replica-diverge: ${id} disagrees about ${person}'s current wait`
        );
    }
  }
}
