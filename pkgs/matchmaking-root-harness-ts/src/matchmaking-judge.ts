import type { CurrentSearch } from '@pkgs/matchmaking-root-shared-ts/identity';
import type { StatusResult } from '@pkgs/matchmaking-root-shared-ts/types';
import type { Known, Ledger } from './matchmaking-ledger';
import { isAvailable, openWaits, report, waitsOf } from './matchmaking-ledger';
import { acceptEachOther, pairOf, sameKindOfMatch } from './matchmaking-people';

export type Seen = {
  readonly at: number;
  readonly outcomes: ReadonlyMap<string, StatusResult | null>;
  readonly shownToStrangers: ReadonlyMap<string, StatusResult | null>;
  readonly current: ReadonlyMap<string, CurrentSearch | null>;
  readonly storedOpen: readonly {
    readonly id: string;
    readonly person: string;
  }[];
};

type Matched = Extract<StatusResult, { readonly status: 'matched' }>;

function membersOf({ wait }: Known, { peers }: Matched): string {
  return [wait.id, ...peers.map(({ participantId }) => participantId)]
    .sort()
    .join(' & ');
}

function judgeKnownMatch(
  ledger: Ledger,
  known: Known,
  outcome: StatusResult | null
): void {
  const kept =
    outcome?.status === 'matched' &&
    outcome.matchId === known.match?.id &&
    membersOf(known, outcome) === known.match.members;
  if (!kept)
    report(
      ledger,
      'match-is-final',
      `${known.wait.id} was matched as ${JSON.stringify(known.match)} and is now ${JSON.stringify(outcome)}`
    );
}

function judgeUnmatched(
  ledger: Ledger,
  { wait, end, refused }: Known,
  outcome: StatusResult | null
): void {
  if (end !== null) {
    if (outcome !== null)
      report(ledger, 'ended-stays-ended', `${wait.id} ended and waits again`);
    return;
  }
  if (outcome === null)
    report(ledger, 'accepted-is-kept', `${wait.id} is gone, nobody ended it`);
  if (refused)
    report(ledger, 'owner-keeps-control', `${wait.id} did not obey its owner`);
}

function judgeOutcome(
  ledger: Ledger,
  known: Known,
  outcome: StatusResult | null
): void {
  const { wait, end, endedIn } = known;
  if (known.match !== null) {
    judgeKnownMatch(ledger, known, outcome);
    return;
  }
  if (outcome?.status !== 'matched') {
    judgeUnmatched(ledger, known, outcome);
    return;
  }
  const givenUpNow = end === 'unavailable' && endedIn === ledger.turn;
  if (end !== null && !givenUpNow)
    report(ledger, 'ended-stays-ended', `${wait.id} ended, then matched`);
  known.match = { id: outcome.matchId, members: membersOf(known, outcome) };
}

function judgePair(
  ledger: Ledger,
  [one, other]: readonly [Known, Known],
  now: number
): void {
  const names = `${one.wait.id} and ${other.wait.id}`;
  if (!sameKindOfMatch(one.wait, other.wait))
    report(ledger, 'pools-never-mix', `${names} wanted different matches`);
  const accepted = [one.wait, one.earlier ?? one.wait].some((mine) =>
    [other.wait, other.earlier ?? other.wait].some((theirs) =>
      acceptEachOther(mine, theirs, now)
    )
  );
  if (!accepted)
    report(ledger, 'people-accept', `${names} do not accept each other`);
  const pair = pairOf(one.wait.person, other.wait.person);
  const restrictedIn = ledger.restricted.get(pair) ?? ledger.turn;
  if (restrictedIn < ledger.turn && !ledger.lifted.has(pair))
    report(ledger, 'restricted-never-match', `${pair} were matched`);
}

function judgeGroup(ledger: Ledger, group: readonly Known[]): void {
  const size = group[0]?.wait.groupSize ?? 0;
  const people = new Set(group.map(({ wait }) => wait.person));
  const views = new Set(group.map(({ match }) => match?.members));
  if (group.length !== size || people.size !== size || views.size !== 1)
    report(
      ledger,
      'match-is-complete',
      `${group.map(({ wait }) => wait.id).join(' & ')} share a match for ${String(size)}, seen as ${[...views].join(' or ')}`
    );
}

function couldMatch(ledger: Ledger, one: Known, other: Known, now: number) {
  return (
    one.wait.person !== other.wait.person &&
    sameKindOfMatch(one.wait, other.wait) &&
    acceptEachOther(one.wait, other.wait, now) &&
    !ledger.restricted.has(pairOf(one.wait.person, other.wait.person))
  );
}

function judgeOrder(
  ledger: Ledger,
  [first, second]: readonly [Known, Known],
  now: number
): void {
  const passedOver = openWaits(ledger).find(
    (known) =>
      (known.turn < second.turn && couldMatch(ledger, known, first, now)) ||
      (known.turn < first.turn && couldMatch(ledger, known, second, now))
  );
  if (passedOver !== undefined)
    report(
      ledger,
      'earlier-go-first',
      `${first.wait.id} and ${second.wait.id} were matched before ${passedOver.wait.id}`
    );
}

function judgeNewMatches(ledger: Ledger, fresh: readonly Known[], now: number) {
  const ids = new Set(fresh.flatMap(({ match }) => match?.id ?? []));
  for (const id of ids) {
    const group = fresh.filter(({ match }) => match?.id === id);
    judgeGroup(ledger, group);
    const pairs = group.flatMap((one, index) =>
      group.slice(index + 1).map((other): [Known, Known] => [one, other])
    );
    for (const pair of pairs) judgePair(ledger, pair, now);
    const [pair] = pairs;
    if (ledger.acts === 1 && pairs.length === 1 && pair !== undefined)
      judgeOrder(ledger, pair, now);
  }
}

function judgeStorage(ledger: Ledger, { storedOpen, current }: Seen): void {
  const stored = storedOpen.map(({ id }) => id).sort();
  const open = openWaits(ledger)
    .map(({ wait }) => wait.id)
    .sort();
  if (stored.join() !== open.join())
    report(
      ledger,
      'storage-holds-open-waits',
      `storage holds ${stored.join(', ') || 'none'}; ${open.join(', ') || 'none'} are open`
    );
  const owners = storedOpen.map(({ person }) => person);
  if (new Set(owners).size !== owners.length)
    report(
      ledger,
      'one-wait-per-person',
      `the open waits belong to ${owners.join(', ')}`
    );
  for (const [person, shown] of current) {
    const latest = waitsOf(ledger, person).at(-1)?.wait.id ?? null;
    if ((shown?.participantId ?? null) !== latest)
      report(
        ledger,
        'one-wait-per-person',
        `${person} last started ${String(latest)}, not ${String(shown?.participantId)}`
      );
  }
}

type Told = Ledger['told'][number];

function judgeTurnedAway(ledger: Ledger, { person, id, outcome }: Told): void {
  const known = ledger.availability.get(person);
  if (known?.turn === ledger.turn) return;
  const available = known?.available ?? true;
  if (outcome === 'started' && !available)
    report(ledger, 'unavailable-never-wait', `${person} started ${String(id)}`);
  if (outcome === 'unavailable' && available)
    report(ledger, 'owner-keeps-control', `${person} was turned away`);
}

function judgeAlreadyWaiting(ledger: Ledger, { person, id }: Told): void {
  const theirs = waitsOf(ledger, person);
  const possible = ledger.acts === 1 ? theirs.slice(-1) : theirs;
  if (!possible.some(({ wait }) => wait.id === id))
    report(
      ledger,
      'one-wait-per-person',
      `${person} was told that ${String(id)} is their wait`
    );
}

function judgeAnswer(ledger: Ledger, told: Told): void {
  if (told.outcome === 'already_waiting') judgeAlreadyWaiting(ledger, told);
  else judgeTurnedAway(ledger, told);
}

function giveUpForTheUnavailable(ledger: Ledger): void {
  for (const known of openWaits(ledger)) {
    if (isAvailable(ledger, known.wait.person)) continue;
    known.end = 'unavailable';
    known.endedIn = ledger.turn;
  }
}

function nextTurn(ledger: Ledger): void {
  for (const known of ledger.waits.values()) {
    known.earlier = null;
    known.refused = false;
  }
  ledger.lifted.clear();
  ledger.claimed.clear();
  ledger.told.length = 0;
  ledger.turn += 1;
  ledger.acts = 0;
}

export function judge(ledger: Ledger, seen: Seen): void {
  for (const told of ledger.told) judgeAnswer(ledger, told);
  giveUpForTheUnavailable(ledger);
  const looked = [...ledger.waits.values()].filter(({ wait }) =>
    seen.outcomes.has(wait.id)
  );
  const unmatched = looked.filter(({ match }) => match === null);
  for (const known of looked)
    judgeOutcome(ledger, known, seen.outcomes.get(known.wait.id) ?? null);
  judgeNewMatches(
    ledger,
    unmatched.filter(({ match }) => match !== null),
    seen.at
  );
  for (const [id, shown] of seen.shownToStrangers)
    if (shown !== null)
      report(ledger, 'waits-are-private', `a stranger was shown ${id}`);
  judgeStorage(ledger, seen);
  nextTurn(ledger);
}

function willingPairs(
  ledger: Ledger,
  now: number
): readonly (readonly [Known, Known])[] {
  const open = openWaits(ledger);
  return open.flatMap((one, index) =>
    open
      .slice(index + 1)
      .filter((other) => couldMatch(ledger, one, other, now))
      .map((other): [Known, Known] => [one, other])
  );
}

export function compatiblePairs(ledger: Ledger, now: number): number {
  return willingPairs(ledger, now).length;
}

function completeGroup(
  ledger: Ledger,
  now: number,
  [one, other]: readonly [Known, Known],
  open: readonly Known[]
): boolean {
  if (one.wait.groupSize === 2) return true;
  const candidates = open.filter(
    (third) =>
      couldMatch(ledger, one, third, now) &&
      couldMatch(ledger, other, third, now)
  );
  if (one.wait.groupSize === 3) return candidates.length > 0;
  return (
    one.wait.groupSize === 4 &&
    candidates.some((third, index) =>
      candidates
        .slice(index + 1)
        .some((fourth) => couldMatch(ledger, third, fourth, now))
    )
  );
}

export function unmatchedGroup(ledger: Ledger, now: number): string | null {
  const open = openWaits(ledger);
  const complete = willingPairs(ledger, now).find((pair) =>
    completeGroup(ledger, now, pair, open)
  );
  return complete === undefined
    ? null
    : complete.map(({ wait }) => wait.id).join(' and ');
}
