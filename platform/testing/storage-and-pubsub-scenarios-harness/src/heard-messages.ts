import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import type {
  BroadcastWorld,
  Claim,
  Person,
  RoomTopic,
  Said,
  Visit,
} from './invited-people';
import { idIn, isInvited } from './invited-people';

const WHO = ['first', 'second', 'third'];

export function watchMessage(world: BroadcastWorld, said: Said): () => void {
  const { people, claims } = world;
  const listening = people.flatMap((person) => {
    const visit = person.visits.get(said.topic);
    const isServed =
      person.pubsub.status() === 'connected' &&
      isInvited(person.at, said.topic);
    if (visit === undefined || !isServed) return [];
    const link = person.pubsub.connection?.() ?? null;
    return [{ person, said, visit, link, changes: person.changes }];
  });
  return () => {
    for (const { changes, ...claim } of listening)
      if (claim.person.changes === changes && !claim.visit.isOver)
        claims.push(claim);
  };
}

function precedes(first: Said, second: Said): boolean {
  return first.via === second.via && first.via !== null
    ? first.begun < second.begun
    : first.done < second.begun;
}

export function hear(
  world: BroadcastWorld,
  person: Person,
  place: { readonly topic: RoomTopic; readonly visit: Visit },
  data: unknown
): void {
  const { findings, said, tally } = world;
  const who = `person ${String(person.at)}`;
  const id = idIn(data);
  const message = said.find((one) => one.id === id);
  tally.latest = `${WHO[person.at] ?? 'somebody'} heard ${place.topic.replace(':', ' ')}`;
  if (message === undefined || message.topic !== place.topic) {
    const evidence = `${who} heard ${String(id)} in ${place.topic}, where nobody said it`;
    breakRule(findings, 'said', evidence);
    return;
  }
  if (person.heard.includes(message))
    breakRule(findings, 'said', `${who} heard ${String(id)} twice`);
  if (place.visit.isOver)
    breakRule(findings, 'said', `${who} heard ${String(id)} after leaving`);
  if (!isInvited(person.at, message.topic))
    breakRule(findings, 'invited', `${who} heard ${message.topic}`);
  const later = person.heard.find(
    (one) => one.topic === message.topic && precedes(message, one)
  );
  if (later !== undefined)
    breakRule(
      findings,
      'order',
      `${who} heard ${String(later.id)} before ${String(id)}, which was said first`
    );
  person.heard.push(message);
}

function isExcused({ person: { pubsub }, visit, link }: Claim): boolean {
  const isLinkLost =
    pubsub.status() === 'down' || (pubsub.connection?.() ?? null) !== link;
  return visit.isOver || isLinkLost;
}

export function judgeClaims({ hub, claims, findings }: BroadcastWorld): void {
  for (const claim of claims.splice(0)) {
    const { person, said } = claim;
    if (isExcused(claim) || person.heard.includes(said)) continue;
    if (hub.isDelivering(person.at)) claims.push(claim);
    else
      breakRule(
        findings,
        'missed',
        `person ${String(person.at)} was connected and never heard ${String(said.id)} in ${said.topic}`
      );
  }
}

export function everybodyHears(
  world: BroadcastWorld,
  since: number
): string | null {
  for (const person of world.people) {
    if (person.pubsub.status() !== 'connected')
      return `person ${String(person.at)} is ${person.pubsub.status()}`;
    const missing = world.said
      .slice(since)
      .filter(({ topic }) => person.visits.has(topic))
      .filter(({ topic }) => isInvited(person.at, topic))
      .find((said) => !person.heard.includes(said));
    if (missing !== undefined)
      return `person ${String(person.at)} did not hear ${String(missing.id)} in ${missing.topic}`;
  }
  return null;
}
