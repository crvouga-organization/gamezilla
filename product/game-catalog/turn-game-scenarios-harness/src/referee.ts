import type {
  GameRules,
  GameSide,
  PlayedPosition,
} from '@platform/turn-game-shared/game-rules';
import { chosen, nextPick } from '@product/game-scenarios-harness/draws';
import type { Performed, Result, Secret, Situation } from './secret-play';
import { dealSecret, offersIn, performed } from './secret-play';

export type Verdict = {
  readonly winner: string | null;
  readonly reason: string | null;
};

type Mirror = {
  readonly position: (position: string) => string;
  readonly action: (action: string, position: string) => string;
  readonly winner?: (winner: string) => string;
  readonly comparable?: (position: string) => string;
};

type Preparing<M> = {
  readonly candidate: (model: M, pick: number) => string;
  readonly allows: (model: M, setup: string) => boolean;
  readonly reads: (setup: string) => string;
};

export type Afresh = {
  readonly board: string;
  readonly turn: GameSide;
  readonly winner: string | null;
};

export type Answered = {
  readonly position: string;
  readonly action: string | null;
};

export type Referee<M> = {
  readonly options: readonly string[];
  readonly starts?: readonly string[];
  readonly arranged?: (secret: Secret, pick: number) => Secret;
  readonly open: (position: string, secret: Secret) => M;
  readonly allows: (model: M, action: string) => boolean;
  readonly legal: (model: M) => readonly string[];
  readonly candidate: (model: M, pick: number) => string;
  readonly nearer: (model: M, pick: number) => string | null;
  readonly offersSome?: (model: M) => boolean;
  readonly idle?: (model: M) => string;
  readonly longRun?: number;
  readonly lateStarts?: readonly string[];
  readonly play: (model: M, action: string, result: Result) => M;
  readonly turn: (model: M) => GameSide;
  readonly verdict: (model: M) => Verdict;
  readonly board: (model: M) => string;
  readonly shown: (position: string, secret: Secret) => string;
  readonly mirror?: Mirror;
  readonly prepared?: Preparing<M>;
  readonly checksHistory?: true;
  readonly forged?: (
    model: M,
    answered: Answered,
    pick: number
  ) => string | null;
  readonly readAfresh?: (
    record: readonly string[],
    position: string
  ) => Afresh | null;
  readonly strange?: (
    model: M,
    position: string,
    pick: number
  ) => string | null;
};

export type Doubt = {
  readonly about:
    | 'offers'
    | 'board'
    | 'ending'
    | 'refusals'
    | 'mirror'
    | 'records'
    | 'positions'
    | 'preparation';
  readonly claim: string;
  readonly evidence: string;
};

export type Playout<M> = {
  readonly rules: GameRules;
  readonly referee: Referee<M>;
  readonly doubts: Doubt[];
  readonly actions: string[];
  readonly trail: string[];
  readonly histories: string[];
  readonly remembers: boolean;
  secret: Secret;
  position: string;
  model: M;
  over: boolean;
  tried: number;
  truncatedReads: number;
  note: string;
};

export type PlayoutInput = {
  readonly options: readonly number[];
  readonly start: number;
};

export function openPlayout<M>(
  rules: GameRules,
  referee: Referee<M>,
  { options, start }: PlayoutInput
): Playout<M> {
  const usual = rules.initial();
  const first =
    referee.starts === undefined ? usual : chosen(referee.starts, start);
  const position = options.reduce(
    (current, option, index) =>
      rules.configuration?.apply(
        current,
        chosen(referee.options, option),
        `${String(start)}:${String(index)}`
      ) ?? current,
    first
  );
  const dealt = dealSecret(rules, position, start);
  const secret = referee.arranged?.(dealt, start) ?? dealt;
  const playout: Playout<M> = {
    rules,
    referee,
    doubts: [],
    actions: [],
    trail: [position],
    histories: [''],
    remembers: first === usual,
    secret,
    position,
    model: referee.open(position, secret),
    over: false,
    tried: 0,
    truncatedReads: 0,
    note: 'open',
  };
  const board = compareBoard(playout);
  if (board !== null) doubt(playout, board);
  return playout;
}

function doubt<M>(playout: Playout<M>, found: Doubt): void {
  if (playout.doubts.every(({ about }) => about !== found.about))
    playout.doubts.push(found);
}

function winnerText(winner: unknown): string | null {
  return winner === null || typeof winner === 'string'
    ? winner
    : JSON.stringify(winner);
}

function situation<M>({
  position,
  secret,
  actions,
  remembers,
}: Playout<M>): Situation {
  return { position, secret, actions: remembers ? actions : [] };
}

export function performedHere<M>(
  playout: Playout<M>,
  proposal: string
): Performed | null {
  return performed(playout.rules, situation(playout), proposal);
}

function same(text: string): string {
  return text;
}

function shownBy(
  played: PlayedPosition | null,
  reads: (position: string) => string,
  names: (winner: string) => string
): string {
  if (played === null) return 'a refusal';
  const winner = winnerText(played.winner);
  return JSON.stringify({
    position: reads(played.position),
    turn: names(played.turn),
    winner: winner === null ? null : names(winner),
    reason: played.reason,
  });
}

function compareMirror<M>(
  { rules, referee, position }: Playout<M>,
  action: string
): Doubt | null {
  const { mirror } = referee;
  if (mirror === undefined) return null;
  const { comparable = same, winner = same } = mirror;
  const expected = shownBy(
    rules.play(position, action, '', []),
    (text) => comparable(mirror.position(text)),
    winner
  );
  const got = shownBy(
    rules.play(
      mirror.position(position),
      mirror.action(action, position),
      '',
      []
    ),
    comparable,
    same
  );
  return got === expected
    ? null
    : {
        about: 'mirror',
        claim: 'the mirrored move does not give the mirrored result',
        evidence: `${action} at ${position}: expected ${expected}, got ${got}`,
      };
}

function compareBoard<M>({
  referee,
  model,
  position,
  secret,
  actions,
}: Playout<M>): Doubt | null {
  const expected = referee.board(model);
  const got = referee.shown(position, secret);
  return got === expected
    ? null
    : {
        about: 'board',
        claim: 'the board after a move is not the one the rules give',
        evidence: `after ${actions.join(' ')}: expected ${expected}, got ${got}`,
      };
}

export function advance<M>(playout: Playout<M>, action: string): void {
  const { referee, position } = playout;
  const played = performedHere(playout, action);
  if (played === null)
    return doubt(playout, {
      about: 'offers',
      claim: 'a move the rules allow is refused',
      evidence: `${action} at ${position}`,
    });
  const mirrored = compareMirror(playout, action);
  if (mirrored !== null) doubt(playout, mirrored);
  playout.model = referee.play(playout.model, action, played);
  playout.position = played.position;
  playout.secret = played.secret;
  playout.actions.push(played.action);
  playout.trail.push(played.position);
  playout.histories.push(played.history);
  const { winner, reason } = referee.verdict(playout.model);
  playout.over = winner !== null;
  const board = compareBoard(playout);
  if (board !== null) doubt(playout, board);
  const expected = JSON.stringify([
    winner,
    winner === null ? null : reason,
    winner === null ? referee.turn(playout.model) : null,
  ]);
  const got = JSON.stringify([
    winnerText(played.winner),
    played.reason,
    played.winner === null ? played.turn : null,
  ]);
  if (got !== expected)
    doubt(playout, {
      about: 'ending',
      claim:
        'the winner, the reason or the next turn is not the one the rules give',
      evidence: `after ${playout.actions.join(' ')}: expected ${expected}, got ${got}`,
    });
}

function expectedOffers<M>(
  { referee, model }: Playout<M>,
  offered: readonly string[]
): readonly string[] {
  const legal = [...referee.legal(model)].sort();
  if (referee.offersSome?.(model) !== true) return legal;
  return offered.length === 0
    ? legal.slice(0, 1)
    : [...new Set(offered)].filter((action) => referee.allows(model, action));
}

export function compareOffers<M>(playout: Playout<M>): void {
  const { rules, referee, model, position, doubts } = playout;
  if (doubts.length > 0) return;
  const offered = [
    ...offersIn(rules, situation(playout), referee.turn(model)),
  ].sort();
  const expected = expectedOffers(playout, offered);
  if (offered.join(' ') === expected.join(' ')) return;
  const missing = expected.filter((action) => !offered.includes(action));
  const extra = offered.filter(
    (action, at) => !expected.includes(action) || offered.indexOf(action) !== at
  );
  doubt(playout, {
    about: 'offers',
    claim: 'the offered moves are not exactly the legal ones',
    evidence: `at ${position}: missing ${missing.join(' ') || 'none'}, extra or repeated ${extra.join(' ') || 'none'}, ${String(offered.length)} offered`,
  });
}

export function attempt<M>(playout: Playout<M>, pick: number): void {
  const { rules, referee, model, position, over } = playout;
  const action = referee.candidate(model, pick);
  const allowed = !over && referee.allows(model, action);
  const accepted = performedHere(playout, action) !== null;
  const proposed = rules.setup?.canPropose?.(position, action) ?? accepted;
  playout.note = allowed ? 'allowed' : 'forbidden';
  if (allowed !== accepted || allowed !== proposed)
    doubt(playout, {
      about: allowed ? 'offers' : 'refusals',
      claim: allowed
        ? 'a move the rules allow is refused'
        : 'a move the rules forbid is accepted',
      evidence: `${action} at ${position}`,
    });
}

const TRIES = 12;

export function legalAction<M>(
  { referee, model }: Playout<M>,
  pick: number
): string | null {
  let next = pick;
  for (let turn = 0; turn < TRIES; turn += 1) {
    const action = referee.candidate(model, next);
    if (referee.allows(model, action)) return action;
    next = nextPick(next);
  }
  const all = referee.legal(model);
  return all.length === 0 ? null : chosen(all, next);
}
