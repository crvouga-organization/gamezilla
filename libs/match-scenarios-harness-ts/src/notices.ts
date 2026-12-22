import type { Account } from './account';
import { accountOf, setupPending, winnersOf } from './account';
import { choiceNamed } from './choices';
import type { Doubt } from './doubts';
import { INVARIANT } from './doubts';
import type { Facts, Notice } from './facts';
import { noticeKey } from './facts';

type Dismissal = { readonly person: string; readonly game: string };

function isDaily({ choice }: Account): boolean {
  return choiceNamed(choice).clock.kind === 'days';
}

function resultFor(account: Account, person: string): string {
  if (account.ending?.outcome === 'aborted') return 'aborted';
  const winners = winnersOf(account);
  if (winners.length === 0) return 'drawn';
  return winners.includes(person) ? 'won' : 'lost';
}

function saying({ says }: Notice, key: string): unknown {
  const payload: unknown = JSON.parse(says);
  return typeof payload === 'object' && payload !== null
    ? Reflect.get(payload, key)
    : undefined;
}

function isToMove(account: Account, person: string): boolean {
  return (
    account.ending === null &&
    account.mover === person &&
    !setupPending(account)
  );
}

function resultClaim(
  account: Account,
  notice: Notice,
  was: Notice | null
): string | null {
  const { ending } = account;
  if (ending === null) return 'a result notice comes although the game goes on';
  if (saying(notice, 'result') !== resultFor(account, notice.person))
    return 'a result notice tells its person another result';
  if (saying(notice, 'reason') !== ending.reason)
    return 'a result notice names another reason';
  return was !== null && !was.shown && notice.shown
    ? 'a dismissed result notice comes back'
    : null;
}

function noticeClaim(
  account: Account | null,
  notice: Notice,
  was: Notice | null
): string | null {
  if (account === null || !account.seats.includes(notice.person))
    return 'somebody gets a notice of a matched game that is not theirs';
  if (!isDaily(account))
    return 'a matched game that is not daily sends notices';
  if (notice.kind === 'result') return resultClaim(account, notice, was);
  return notice.shown && !isToMove(account, notice.person)
    ? 'a turn notice comes to somebody who is not to move'
    : null;
}

function hasGone(was: Notice, now: Notice | undefined): boolean {
  return was.kind === 'result' && was.shown && now?.shown !== true;
}

export function noticeDoubts(
  before: Facts,
  after: Facts,
  dismissal: Dismissal | null
): readonly Doubt[] {
  const invariant = INVARIANT.notices;
  const changed = [...after.notices].flatMap(([key, notice]): Doubt[] => {
    const was = before.notices.get(key) ?? null;
    if (JSON.stringify(was) === JSON.stringify(notice)) return [];
    const row = after.games.get(notice.game);
    const account = row === undefined ? null : accountOf(row);
    const claim = noticeClaim(account, notice, was);
    return claim === null
      ? []
      : [{ invariant, claim, evidence: { was, notice, account } }];
  });
  const gone = [...before.notices].flatMap(([key, was]): Doubt[] => {
    const now = after.notices.get(key);
    const isOwn =
      dismissal?.person === was.person && dismissal.game === was.game;
    return !hasGone(was, now) || isOwn
      ? []
      : [
          {
            invariant,
            claim:
              'a result notice goes although its person did not dismiss it',
            evidence: { was, now, dismissal },
          },
        ];
  });
  return [...changed, ...gone];
}

function missingClaim(
  account: Account,
  person: string,
  { notices }: Facts
): string | null {
  const turn = notices.get(noticeKey(person, 'turn', account.id));
  const result = notices.get(noticeKey(person, 'result', account.id));
  if (account.ending !== null && result === undefined)
    return 'somebody never hears how their daily game ended';
  if (!isToMove(account, person))
    return turn?.shown === true
      ? 'a turn notice stays although its person is not to move'
      : null;
  if (turn?.shown !== true)
    return 'the person to move in a daily game gets no turn notice';
  return turn.unread && saying(turn, 'revision') === account.version
    ? null
    : 'the turn notice is still about an earlier turn';
}

export function deliveryDoubts(
  accounts: readonly Account[],
  facts: Facts
): readonly Doubt[] {
  return accounts.filter(isDaily).flatMap((account) =>
    account.seats.flatMap((person): Doubt[] => {
      const claim = missingClaim(account, person, facts);
      const notices = [...facts.notices.values()].filter(
        (notice) => notice.game === account.id && notice.person === person
      );
      return claim === null
        ? []
        : [
            {
              invariant: INVARIANT.noticesArrive,
              claim,
              evidence: { person, account, notices },
            },
          ];
    })
  );
}
