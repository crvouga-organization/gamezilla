import type {
  GameRules,
  GameSetups,
  PlayedPosition,
  TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  GAME_SIDES,
  gameSides,
  plainWinner,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { Account, Ending } from './account';
import { setupPending } from './account';
import type { Choice } from './choices';
import { turnRulesOf } from './choices';
import type { Chances } from './clock-rules';
import { afterThinking, afterTime, endedAs, leftEarly } from './clock-rules';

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
  const { account, person, games, choice, nowMs } = at;
  const refusals = moveRefusals(at, version);
  if (refusals.length > 0) return refused(...refusals);
  const { position, seats, drawBy } = account;
  const rules = turnRulesOf(games, position);
  const taken = resolved(rules, position, action, at.secrets);
  const played = taken === null ? null : at.play(rules, account, taken);
  if (played === null) return refused('CHESS_ILLEGAL_MOVE');
  const moved: Account = {
    ...afterThinking(account, choice.clock, nowMs),
    position: played.position,
    history: played.history,
    version: version + 1,
    underWay: version + 1 >= seats.length,
    mover: seats[GAME_SIDES.indexOf(played.turn)] ?? '',
    drawBy: drawBy[0] === person ? drawBy : [],
  };
  if (played.winner === null) return counts(moved);
  const winner = plainWinner(played.winner, gameSides(rules));
  return counts(
    endedAs(moved, {
      outcome: typeof winner === 'string' ? winner : winner.join(','),
      reason: played.reason ?? '',
    })
  );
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
    drawBy.length < account.seats.length
      ? { ...account, drawBy }
      : leftEarly(
          account,
          { outcome: 'draw', reason: 'agreement' },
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

const LEAVING = {
  abort: judgeAborting,
  resign: judgeResigning,
  withdraw: judgeWithdrawing,
} as const;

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

function judgeOver(at: Case, deed: Deed, justNow: boolean): Verdict {
  const { account } = at;
  const aborted = account.ending?.outcome === 'aborted';
  if (deed.kind === 'sync' || deed.kind === 'withdraw') return counts(account);
  if (deed.kind === 'resign' || deed.kind === 'abort')
    return {
      next: justNow || aborted === (deed.kind === 'abort') ? account : null,
      refusals: [OVER],
    };
  return refused(OVER);
}

function judgeUnfinished(at: Case, deed: Deed): Verdict {
  switch (deed.kind) {
    case 'move':
      return judgeMove(at, deed);
    case 'setup':
      return judgeSetup(at, deed.setup);
    case 'abort':
    case 'resign':
    case 'withdraw':
      return LEAVING[deed.kind](at);
    case 'offer-draw':
      return agreeToDraw(at);
    case 'accept-draw':
      return offered(at) ?? agreeToDraw(at);
    case 'decline-draw':
      return offered(at) ?? counts({ ...at.account, drawBy: [] });
    default:
      return counts(at.account);
  }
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
