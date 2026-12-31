import { expect, test } from 'bun:test';
import { APP } from '@product/app-shell-shared/app-subs';
import type { Reply } from '@product/command-server-harness/command-server';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import type { Account } from '../src/account';
import { INVARIANT } from '../src/doubts';
import { MatchLedger } from '../src/ledger';
import type { Deed } from '../src/rulings';

type Request = { readonly deed: Deed; readonly first: Reply };

const NOW_MS = 1_800_000_000_000;
const CHOICE = 'connect-four/5+3';
const STARTED: Account = {
  id: 'match',
  choice: CHOICE,
  seats: ['ann', 'bob'],
  position: APP.turnGames.forControl(CHOICE).initial(),
  history: '',
  version: 0,
  underWay: false,
  ready: null,
  mover: 'ann',
  sinceMs: NOW_MS,
  leftMs: [300_000, 300_000],
  drawBy: [],
  standIns: [],
  turnDueMs: null,
  ending: null,
  rematchBy: [],
  rematchOf: null,
};
const RESIGNED: Account = {
  ...STARTED,
  mover: '',
  ending: { outcome: 'black', reason: 'resignation' },
};

function refusedWith(code: string): Reply {
  return { kind: 'refused', code, message: code };
}

const APPLIED: Reply = { kind: 'applied' };
const UNAVAILABLE = refusedWith('CHESS_GAME_UNAVAILABLE');
const EARLY_MOVE: Request = {
  deed: { kind: 'move', version: 0, action: '4' },
  first: refusedWith('CHESS_NOT_YOUR_TURN'),
};
const EARLY_AGREEMENT: Request = {
  deed: { kind: 'accept-draw' },
  first: refusedWith('CHESS_NO_DRAW_OFFER'),
};

const LEFT_THE_ROOM = { ends: true, isEmptied: true };

function answeredAgain(
  { deed, first }: Request,
  { ends, isEmptied }: { readonly ends: boolean; readonly isEmptied: boolean },
  second: Reply
): string | null {
  const ledger = new MatchLedger(APP.turnGames, () => NOW_MS);
  const life = ledger.lives.begin(STARTED);
  life.inRoom = 0;
  const id = 'request-1';
  ledger.asked({
    id,
    request: id,
    command: 'the request',
    person: 'bob',
    wish: { kind: 'play', game: STARTED.id, deed },
    atMs: NOW_MS,
  });
  ledger.answered(id, first);
  if (ends) ledger.lives.advance(life, RESIGNED);
  if (isEmptied) ledger.lives.emptied(matchRoomTopic(STARTED.id));
  expect(ledger.doubts.about(INVARIANT.answers)).toBeNull();
  ledger.answered(id, second);
  return ledger.doubts.about(INVARIANT.answers)?.claim ?? null;
}

test('a move that arrives again after its finished game left the room may be told that the game is unavailable', () => {
  expect(answeredAgain(EARLY_MOVE, LEFT_THE_ROOM, UNAVAILABLE)).toBeNull();
});

test.each([
  [
    'a move whose game goes on',
    EARLY_MOVE,
    { ends: false, isEmptied: false },
    UNAVAILABLE,
  ],
  [
    'a move whose unfinished game left the room',
    EARLY_MOVE,
    { ends: false, isEmptied: true },
    UNAVAILABLE,
  ],
  [
    'a move whose finished game is still in the room',
    EARLY_MOVE,
    { ends: true, isEmptied: false },
    UNAVAILABLE,
  ],
  [
    'a move that is refused for another reason',
    EARLY_MOVE,
    LEFT_THE_ROOM,
    refusedWith('CHESS_BOARD_CHANGED'),
  ],
  ['a move that counts after all', EARLY_MOVE, LEFT_THE_ROOM, APPLIED],
  ['an agreement to a draw', EARLY_AGREEMENT, LEFT_THE_ROOM, UNAVAILABLE],
])(
  '%s must be answered alike when it arrives again',
  (_, request, between, second) => {
    expect(answeredAgain(request, between, second)).toBe(
      'the request is answered differently when it arrives again'
    );
    expect(answeredAgain(request, between, request.first)).toBeNull();
  }
);
