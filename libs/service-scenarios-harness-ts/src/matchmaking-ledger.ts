import type {
  JoinInput,
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@pkgs/matchmaking-root-shared-ts/types';
import type { Wait, Wish } from './matchmaking-people';

export type MatchmakingRule =
  | 'match-is-final'
  | 'match-is-complete'
  | 'people-accept'
  | 'restricted-never-match'
  | 'pools-never-mix'
  | 'ended-stays-ended'
  | 'accepted-is-kept'
  | 'one-wait-per-person'
  | 'unavailable-never-wait'
  | 'only-the-owner-acts'
  | 'owner-keeps-control'
  | 'waits-are-private'
  | 'repeats-keep-answers'
  | 'storage-holds-open-waits'
  | 'earlier-go-first';

export type Known = {
  wait: Wait;
  readonly turn: number;
  readonly place: number;
  rangePlace: number;
  earlier: Wait | null;
  end: 'stopped' | 'unavailable' | null;
  endedIn: number | null;
  refused: boolean;
  match: { readonly id: string; readonly members: string } | null;
};

export type Asked =
  | {
      readonly kind: 'begin';
      readonly person: string;
      readonly input: JoinInput;
      readonly wish: Wish;
    }
  | {
      readonly kind: 'stop';
      readonly person: string;
      readonly waitId: string;
    }
  | {
      readonly kind: 'change';
      readonly person: string;
      readonly waitId: string;
      readonly range: number;
    };

export type Ledger = {
  readonly waits: Map<string, Known>;
  readonly asked: Map<string, Asked>;
  readonly answers: Map<string, string>;
  readonly accepted: Map<string, number>;
  readonly availability: Map<
    string,
    { readonly available: boolean; readonly turn: number }
  >;
  readonly restricted: Map<string, number>;
  readonly lifted: Set<string>;
  readonly claimed: Set<string>;
  readonly broken: Map<MatchmakingRule, string>;
  readonly told: {
    readonly person: string;
    readonly id: string | null;
    readonly outcome: JoinResult['outcome'];
  }[];
  turn: number;
  acts: number;
};

export function openLedger(): Ledger {
  return {
    waits: new Map(),
    asked: new Map(),
    answers: new Map(),
    accepted: new Map(),
    availability: new Map(),
    restricted: new Map(),
    lifted: new Set(),
    claimed: new Set(),
    broken: new Map(),
    told: [],
    turn: 0,
    acts: 0,
  };
}

export function report(
  { broken }: Ledger,
  rule: MatchmakingRule,
  evidence: string
): void {
  if (!broken.has(rule)) broken.set(rule, evidence);
}

export function openWaits({ waits }: Ledger): readonly Known[] {
  return [...waits.values()].filter(
    ({ end, match }) => end === null && match === null
  );
}

export function undecidedWaits({ waits, turn }: Ledger): readonly Known[] {
  return [...waits.values()].filter(
    ({ match, endedIn }) => match === null && (endedIn ?? turn) === turn
  );
}

export function waitsOf({ waits }: Ledger, person: string): readonly Known[] {
  return [...waits.values()]
    .filter(({ wait }) => wait.person === person)
    .toSorted((one, other) => one.place - other.place);
}

export function isAvailable(ledger: Ledger, person: string): boolean {
  return ledger.availability.get(person)?.available ?? true;
}

export function noteAccepted({ accepted }: Ledger, requestId: string): number {
  const place = accepted.get(requestId) ?? accepted.size + 1;
  accepted.set(requestId, place);
  return place;
}

function isRepeat(
  ledger: Ledger,
  requestId: string,
  answer: JoinResult | LeaveResult | UpdateFormulasResult
): boolean {
  const given = JSON.stringify(answer);
  const before = ledger.answers.get(requestId);
  if (before === undefined) {
    ledger.answers.set(requestId, given);
    return false;
  }
  if (before !== given)
    report(
      ledger,
      'repeats-keep-answers',
      `${requestId} was answered ${before}, then ${given}`
    );
  return true;
}

export function noteBegin(
  ledger: Ledger,
  requestId: string,
  { participantId: id, outcome }: JoinResult,
  since: number
): void {
  const asked = ledger.asked.get(requestId);
  if (asked?.kind !== 'begin') return;
  if (isRepeat(ledger, requestId, { participantId: id, outcome })) return;
  const { person, wish } = asked;
  ledger.told.push({ person, id, outcome });
  if (outcome !== 'started' || id === null) return;
  if (ledger.waits.has(id)) {
    report(ledger, 'ended-stays-ended', `${id} was started a second time`);
    return;
  }
  const place = noteAccepted(ledger, requestId);
  ledger.waits.set(id, {
    wait: { ...wish, id, person, since },
    turn: ledger.turn,
    place,
    rangePlace: place,
    earlier: null,
    end: null,
    endedIn: null,
    refused: false,
    match: null,
  });
}

function endedBefore({ turn }: Ledger, { endedIn }: Known): boolean {
  return endedIn !== null && endedIn < turn;
}

export function noteStop(
  ledger: Ledger,
  requestId: string,
  { removed }: LeaveResult
): void {
  const asked = ledger.asked.get(requestId);
  if (asked?.kind !== 'stop') return;
  if (isRepeat(ledger, requestId, { removed })) return;
  const known = ledger.waits.get(asked.waitId);
  const owns = known?.wait.person === asked.person;
  if (removed && !owns)
    report(
      ledger,
      'only-the-owner-acts',
      `${asked.person} stopped ${asked.waitId}`
    );
  if (known === undefined || !owns) return;
  if (!removed) {
    known.refused = true;
    return;
  }
  if (endedBefore(ledger, known))
    report(ledger, 'ended-stays-ended', `${asked.waitId} was stopped again`);
  known.end = 'stopped';
  known.endedIn = ledger.turn;
}

export function noteChange(
  ledger: Ledger,
  requestId: string,
  { updated }: UpdateFormulasResult
): void {
  const asked = ledger.asked.get(requestId);
  if (asked?.kind !== 'change') return;
  if (isRepeat(ledger, requestId, { updated })) return;
  const known = ledger.waits.get(asked.waitId);
  const owns = known?.wait.person === asked.person;
  if (updated && !owns)
    report(
      ledger,
      'only-the-owner-acts',
      `${asked.person} changed ${asked.waitId}`
    );
  if (known === undefined || !owns) return;
  if (!updated) {
    known.refused = true;
    return;
  }
  if (endedBefore(ledger, known))
    report(
      ledger,
      'ended-stays-ended',
      `${asked.waitId} changed after its end`
    );
  const place = noteAccepted(ledger, requestId);
  if (place < known.rangePlace) return;
  known.rangePlace = place;
  known.earlier = known.wait;
  known.wait = { ...known.wait, range: asked.range };
}
