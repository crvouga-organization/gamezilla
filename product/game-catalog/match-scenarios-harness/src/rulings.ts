import type {
  GameRules,
  GameSetups,
  PlayedPosition,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { GAME_SIDES, gameSides } from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import type { Account, Ending } from './account';
import { sameAccount, setupPending, stayedIn } from './account';
import type { Choice } from './choices';
import { turnRulesOf } from './choices';
import type { Chances } from './clock-rules';
import {
  afterLeaving,
  afterReturning,
  afterThinking,
  afterTime,
  endedAs,
  leftEarly,
  withTimeForTurn,
} from './clock-rules';

export type Deed =
  | {
      readonly kind: 'move';
      readonly version: number;
      readonly action: string;
    }
  | { readonly kind: 'setup'; readonly setup: string }
  | {
      readonly kind:
        | 'abort'
        | 'resign'
        | 'withdraw'
        | 'take-back'
        | 'offer-draw'
        | 'accept-draw'
        | 'decline-draw'
        | 'offer-rematch'
        | 'accept-rematch'
        | 'decline-rematch'
        | 'sync';
    };

export type Secrets = {
  readonly setups: GameSetups | null;
  readonly hidden: string | null;
};

export type Ruling = {
  readonly settled: Account;
  readonly next: Account | null;
  readonly refusals: readonly string[];
  readonly starts?: true;
  readonly mayBe?: readonly Account[];
};

type Play = (
  rules: GameRules,
  { position, history }: Pick<Account, 'position' | 'history'>,
  action: string
) => PlayedPosition | null;

type Matter = {
  readonly account: Account;
  readonly choice: Choice;
  readonly games: TurnGames;
  readonly play: Play;
  readonly nowMs: number;
  readonly secrets: Secrets;
  readonly hindrances: (seat: string, asker: string) => readonly string[];
  readonly occupations: (person: string) => readonly string[];
};

type Case = Matter & { readonly person: string };
type Verdict = Omit<Ruling, 'settled'>;

export const NO_SECRETS: Secrets = { setups: null, hidden: null };

export function rememberedPlay(): Play {
  const played = new Map<string, PlayedPosition | null>();
  return (rules, { position, history }, action) => {
    const key = JSON.stringify([position, history, action]);
    const known = played.get(key);
    if (known !== undefined) return known;
    const next = rules.play(position, action, history, []);
    played.set(key, next);
    return next;
  };
}

export const OVER = 'CHESS_GAME_OVER';
const AGREEMENT = 'agreement';
const SEAT_LEFT = 'CHESS_SEAT_LEFT';

function counts(next: Account): Verdict {
  return { next, refusals: [] };
}

function refused(...refusals: readonly string[]): Verdict {
  return { next: null, refusals };
}

function agreed(people: readonly string[], person: string): readonly string[] {
  return people.includes(person) ? people : [...people, person];
}

function resolved(
  rules: GameRules,
  position: string,
  proposal: string,
  { setups, hidden }: Secrets
): string | null {
  if (rules.setup !== undefined)
    return setups === null
      ? null
      : rules.setup.resolve(position, proposal, setups, 'reveal-on-victory');
  if (rules.hands === undefined) return proposal;
  if (hidden === null) return null;
  const resolution = rules.hands.resolve(position, proposal, hidden);
  return 'refusal' in resolution ? null : resolution.action;
}

function moveRefusals(
  { account, person, choice }: Case,
  version: number
): readonly string[] {
  if (choice.play === 'live') return ['GAME_CONTINUOUS_CONTROLS'];
  return [
    ...(version === account.version ? [] : ['CHESS_BOARD_CHANGED']),
    ...(person === account.mover ? [] : ['CHESS_NOT_YOUR_TURN']),
    ...(setupPending(account) ? ['CHESS_SETUP_UNFINISHED'] : []),
  ];
}

function judgeMove(
  at: Case,
  { version, action }: { readonly version: number; readonly action: string }
): Verdict {
  const { account, person } = at;
  const isBack = account.mover === person && account.standIns.includes(person);
  const refusals = [
    ...moveRefusals(at, version),
    ...(isBack ? at.occupations(person) : []),
  ];
  if (refusals.length > 0) return refused(...refusals);
  const own = isBack ? afterReturning(account, person, at) : account;
  const moved = movedOn({ ...at, account: own }, action);
  return moved === null ? refused('CHESS_ILLEGAL_MOVE') : counts(moved);
}

function winnersAmongStayed(
  { games, choice }: Case,
  account: Account,
  winner: string | readonly string[]
): string {
  const named = typeof winner === 'string' ? winner : winner.join(',');
  const limit = games.capability(choice.game, 'matchmaking')?.turnLimit;
  if (limit === undefined || account.standIns.length === 0) return named;
  const stayed = stayedIn(account);
  const sides = GAME_SIDES.filter((_, seat) =>
    stayed.includes(account.seats[seat] ?? '')
  );
  const rules = turnRulesOf(games, account.position);
  const best = plainWinner(
    limit.winners(account.position, sides),
    gameSides(rules)
  );
  return typeof best === 'string' ? best : best.join(',');
}

function movedOn(at: Case, action: string): Account | null {
  const { account, person, games, choice, nowMs } = at;
  const { position, seats, drawBy, version } = account;
  const rules = turnRulesOf(games, position);
  const taken = resolved(rules, position, action, at.secrets);
  const played = taken === null ? null : at.play(rules, account, taken);
  if (played === null) return null;
  const moved: Account = {
    ...afterThinking(account, choice.clock, nowMs),
    position: played.position,
    history: played.history,
    version: version + 1,
    underWay: version + 1 >= seats.length,
    mover: seats[GAME_SIDES.indexOf(played.turn)] ?? '',
    drawBy: drawBy[0] === person ? drawBy : [],
  };
  if (played.winner === null) return withTimeForTurn(moved, at);
  const winner = plainWinner(played.winner, gameSides(rules));
  return endedAs(moved, {
    outcome: winnersAmongStayed(at, moved, winner),
    reason: played.reason ?? '',
  });
}

function playsFor({ account, games, secrets }: Case): readonly string[] {
  const rules = turnRulesOf(games, account.position);
  const side = GAME_SIDES[account.seats.indexOf(account.mover)];
  if (rules.hands === undefined) return rules.legal(account.position);
  return secrets.hidden === null || side === undefined
    ? []
    : rules.hands.proposals(
        account.position,
        rules.hands.hand(secrets.hidden, side)
      );
}

function judgeTurnTime(at: Case): Verdict {
  const { account, nowMs } = at;
  const { mover, standIns, turnDueMs } = account;
  if (turnDueMs === null || nowMs < turnDueMs) return counts(account);
  const left = standIns.includes(mover)
    ? account
    : afterLeaving(account, mover, at);
  if (left.ending !== null) return counts(left);
  const seat = { ...at, account: left, person: mover };
  const mayBe = playsFor(seat).flatMap((action) => {
    const moved = movedOn(seat, action);
    return moved === null ? [] : [moved];
  });
  return { ...counts(mayBe[0] ?? left), mayBe };
}

function judgeReturning(at: Case): Verdict {
  const { account, person } = at;
  if (!account.standIns.includes(person))
    return refused('CHESS_SEAT_NOT_TAKEN');
  const reasons = at.occupations(person);
  return reasons.length > 0
    ? refused(...reasons)
    : counts(afterReturning(account, person, at));
}

function judgeSetup(at: Case, setup: string): Verdict {
  const { account, games, person, nowMs } = at;
  const { ready, seats, position } = account;
  if (ready === null) return refused('CHESS_NO_SETUP');
  if (ready.includes(person)) return refused('CHESS_SETUP_CHOSEN');
  const rules = games.forPosition(position).setup;
  if (rules?.accept(setup, position) == null)
    return refused('CHESS_SETUP_INCOMPLETE');
  const chosen = seats.filter(
    (seat) => seat === person || ready.includes(seat)
  );
  return counts({
    ...account,
    ready: chosen,
    sinceMs: chosen.length === seats.length ? nowMs : account.sinceMs,
  });
}

function agreeToDraw({ account, person, choice, nowMs }: Case): Verdict {
  const drawBy = agreed(account.drawBy, person);
  return counts(
    stayedIn(account).some((seat) => !drawBy.includes(seat))
      ? { ...account, drawBy }
      : leftEarly(
          account,
          { outcome: 'draw', reason: AGREEMENT },
          { clock: choice.clock, nowMs }
        )
  );
}

function offered({ account, person }: Case): Verdict | null {
  if (account.drawBy.length === 0) return refused('CHESS_NO_DRAW_OFFER');
  return account.drawBy[0] === person ? refused('CHESS_OWN_DRAW_OFFER') : null;
}

function withoutPlayer({ account, person }: Case, reason: string): Ending {
  if (account.seats.length > 2)
    return { outcome: 'draw', reason: 'participant withdrew' };
  return { outcome: person === account.seats[0] ? 'black' : 'white', reason };
}

function judgeResigning(at: Case): Verdict {
  const { account, choice, nowMs } = at;
  if (!account.underWay || setupPending(account))
    return refused('CHESS_ABORT_INSTEAD');
  if (choice.turnMs !== null)
    return counts(afterLeaving(account, at.person, at));
  const ending = withoutPlayer(at, 'resignation');
  return counts(leftEarly(account, ending, { clock: choice.clock, nowMs }));
}

function judgeWithdrawing(at: Case): Verdict {
  const { account, choice, nowMs } = at;
  const reason = 'account deletion';
  const ending =
    account.underWay || account.seats.length > 2
      ? withoutPlayer(at, reason)
      : { outcome: 'aborted', reason };
  return counts(leftEarly(account, ending, { clock: choice.clock, nowMs }));
}

function judgeAborting({ account, choice, nowMs }: Case): Verdict {
  if (account.underWay && !setupPending(account))
    return refused('CHESS_ABORT_TOO_LATE');
  return counts(
    leftEarly(
      account,
      { outcome: 'aborted', reason: 'abort' },
      { clock: choice.clock, nowMs }
    )
  );
}

function judgeRematch(at: Case, kind: Deed['kind']): Verdict {
  const { account, person, hindrances } = at;
  const { ending, rematchBy, seats } = account;
  if (ending === null) return refused('CHESS_GAME_NOT_OVER');
  if (ending.outcome === 'aborted')
    return refused('CHESS_NO_REMATCH_AFTER_ABORT');
  if (kind !== 'offer-rematch') {
    if (rematchBy.length === 0) return refused('CHESS_REMATCH_ENDED');
    if (rematchBy[0] === person) return refused('CHESS_OWN_REMATCH_OFFER');
  }
  if (kind === 'decline-rematch') return counts({ ...account, rematchBy: [] });
  const reasons = seats.flatMap((seat) => hindrances(seat, person));
  if (reasons.length > 0) return refused(...reasons);
  const wanted = agreed(rematchBy, person);
  return wanted.length < seats.length
    ? counts({ ...account, rematchBy: wanted })
    : { ...counts({ ...account, rematchBy: [] }), starts: true };
}

const MAY_HAVE_COME_TRUE: Readonly<
  Partial<Record<Deed['kind'], (ending: Ending | null) => boolean>>
> = {
  abort: (ending) => ending?.outcome === 'aborted',
  resign: (ending) => ending?.outcome !== 'aborted',
  'offer-draw': (ending) => ending?.reason === AGREEMENT,
  'accept-draw': (ending) => ending?.reason === AGREEMENT,
};

function judgeOver(at: Case, { kind }: Deed, justNow: boolean): Verdict {
  const { account } = at;
  if (kind === 'sync' || kind === 'withdraw') return counts(account);
  const isLeaving = kind === 'resign' || kind === 'abort';
  const cameTrue = MAY_HAVE_COME_TRUE[kind]?.(account.ending) === true;
  return {
    next: cameTrue || (justNow && isLeaving) ? account : null,
    refusals: account.standIns.includes(at.person) ? [OVER, SEAT_LEFT] : [OVER],
  };
}

const WHILE_PLAYED: Readonly<
  Partial<Record<Deed['kind'], (at: Case) => Verdict>>
> = {
  abort: judgeAborting,
  resign: judgeResigning,
  withdraw: judgeWithdrawing,
  'take-back': judgeReturning,
  sync: judgeTurnTime,
  'offer-draw': agreeToDraw,
  'accept-draw': (at) => offered(at) ?? agreeToDraw(at),
  'decline-draw': (at) => offered(at) ?? counts({ ...at.account, drawBy: [] }),
};

const FOR_THE_SEAT: ReadonlySet<Deed['kind']> = new Set<Deed['kind']>([
  'abort',
  'resign',
  'offer-draw',
  'accept-draw',
  'decline-draw',
]);

function judgeUnfinished(at: Case, deed: Deed): Verdict {
  if (FOR_THE_SEAT.has(deed.kind) && at.account.standIns.includes(at.person))
    return refused(SEAT_LEFT);
  if (deed.kind === 'move') return judgeMove(at, deed);
  if (deed.kind === 'setup') return judgeSetup(at, deed.setup);
  return WHILE_PLAYED[deed.kind]?.(at) ?? counts(at.account);
}

export function outcomeLike(
  { mayBe = [], next, settled }: Ruling,
  actual: Account
): Account {
  return mayBe.find((each) => sameAccount(each, actual)) ?? next ?? settled;
}

export function isRematch({ kind }: Deed): boolean {
  return kind.endsWith('-rematch');
}

function chancesIn(games: TurnGames): Chances {
  return (position, seat) => {
    const side = GAME_SIDES[seat];
    const rules = games.turnsForPosition(position);
    return (
      side === undefined || rules === undefined || rules.canWin(position, side)
    );
  };
}

export function judge(matter: Matter, person: string, deed: Deed): Ruling {
  const { account: before, choice, games, nowMs } = matter;
  const account = afterTime(before, choice.clock, {
    nowMs,
    canWin: chancesIn(games),
  });
  const at = { ...matter, account, person };
  const verdict = (): Verdict => {
    if (!account.seats.includes(person) && deed.kind !== 'sync')
      return refused('CHESS_GAME_UNAVAILABLE', 'CHESS_MATCHED_ONLY');
    if (isRematch(deed)) return judgeRematch(at, deed.kind);
    return account.ending === null
      ? judgeUnfinished(at, deed)
      : judgeOver(at, deed, account !== before);
  };
  return { settled: account, ...verdict() };
}
