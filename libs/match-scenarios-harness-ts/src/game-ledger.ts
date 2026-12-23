import type { RoomDecision } from '@libs/command-server-harness-ts/server-rooms';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { DecideMultiplayerGame } from '@libs/game-matchmaking-shared-ts/match-intent';
import {
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { Account } from './account';
import { accountOf, isPlayedBy, sameAccount } from './account';
import type { Choice } from './choices';
import { choiceNamed } from './choices';
import type { Doubts } from './doubts';
import { compareAccounts, INVARIANT } from './doubts';
import type { Deed, Ruling, Secrets } from './rulings';
import { judge, NO_SECRETS, rememberedPlay } from './rulings';

export type Life = {
  readonly choice: Choice;
  readonly states: Account[];
  readonly moves: string[];
  recorded: number;
  inRoom: number | null;
};

export type Asking = {
  readonly person: string;
  readonly deed: Deed;
  readonly nowMs: number;
  readonly secrets: Secrets;
};

type Around = {
  readonly games: TurnGames;
  readonly doubts: Doubts;
  readonly isSeeking: (person: string) => boolean;
  readonly counted: (person: string, request: string) => void;
};

type RoomNews =
  | { readonly kind: 'told' }
  | {
      readonly kind: 'deed';
      readonly person: string;
      readonly request: string;
      readonly deed: Deed;
    }
  | { readonly kind: 'other' };

const COMMAND = 'match-command:';

function requestIn(commandId: string): string {
  if (!commandId.startsWith(COMMAND)) return commandId;
  const parts: unknown = JSON.parse(commandId.slice(COMMAND.length));
  return Array.isArray(parts) ? String(parts[1]) : commandId;
}

function newsIn({ payload, commandId, identity }: RoomDecision): RoomNews {
  if (MultiplayerGameChanged.is(payload)) return { kind: 'told' };
  if (SubmitMatchMove.is(payload)) {
    const { revision, uci } = payload.payload;
    return {
      kind: 'deed',
      person: identity,
      request: commandId,
      deed: { kind: 'move', version: revision, action: uci },
    };
  }
  if (!DecideMultiplayerGame.is(payload)) return { kind: 'other' };
  const intent = payload.payload;
  if (intent.kind === 'claim-win') return { kind: 'other' };
  return {
    kind: 'deed',
    person: intent.actorId,
    request: requestIn(commandId),
    deed:
      intent.kind === 'move'
        ? { kind: 'move', version: intent.revision, action: intent.uci }
        : { kind: intent.kind },
  };
}

export function truthOf({ states }: Life): Account {
  return present(states.at(-1), 'the last state of a game');
}

export function isUnfinished(life: Life): boolean {
  return truthOf(life).ending === null;
}

function roomDecides(life: Life): boolean {
  const { play } = life.choice;
  return (play === 'open' || play === 'live') && isUnfinished(life);
}

function placeOf({ choice, states }: Life, account: Account): number {
  const { ending, position } = account;
  const boardMovesByItself = choice.play === 'live' && ending === null;
  return states.findLastIndex((state) =>
    sameAccount(boardMovesByItself ? { ...state, position } : state, account)
  );
}

function placeInRoom(life: Life, inRoom: Account): number {
  if (roomDecides(life)) return placeOf(life, inRoom);
  const { drawBy, rematchBy } = inRoom;
  return life.states.findLastIndex((state) =>
    sameAccount({ ...state, drawBy, rematchBy }, inRoom)
  );
}

function withRecordedOffer(
  life: Life,
  before: Account,
  after: Account
): Account {
  const isLeftAlone =
    JSON.stringify(before.rematchBy) === JSON.stringify(after.rematchBy);
  return isLeftAlone && !isUnfinished(life)
    ? { ...after, rematchBy: truthOf(life).rematchBy }
    : after;
}

function moveKey(person: string, { kind, ...rest }: Deed): string {
  return JSON.stringify([kind, person, rest]);
}

function clockStoppedIn(
  before: Account,
  expected: Account,
  inRoom: Account
): Account {
  const isLeftRunning =
    before.ending === null &&
    inRoom.ending !== null &&
    inRoom.version === before.version &&
    JSON.stringify(inRoom.leftMs) === JSON.stringify(before.leftMs);
  return isLeftRunning ? { ...inRoom, leftMs: expected.leftMs } : inRoom;
}

export class GameLedger {
  private readonly lives = new Map<string, Life>();
  private readonly play = rememberedPlay();

  constructor(private readonly around: Around) {}

  life(id: string): Life | null {
    return this.lives.get(id) ?? null;
  }

  all(): readonly Life[] {
    return [...this.lives.values()];
  }

  livesOf(person: string): readonly Life[] {
    return this.all().filter((life) => truthOf(life).seats.includes(person));
  }

  isRepeated(life: Life, { person, deed }: Asking): boolean {
    return deed.kind === 'move' && life.moves.includes(moveKey(person, deed));
  }

  rule(life: Life, { person, deed, nowMs, secrets }: Asking): Ruling {
    const { games, isSeeking } = this.around;
    const account = truthOf(life);
    const isElsewhere = (seat: string): boolean =>
      this.livesOf(seat).at(-1) !== life;
    return judge(
      {
        account,
        choice: life.choice,
        games,
        play: this.play,
        nowMs,
        secrets,
        occupations: (seat) => [
          ...(isSeeking(seat) ? ['CHESS_ALREADY_LOOKING'] : []),
          ...(this.livesOf(seat).some(
            (other) => other !== life && isPlayedBy(truthOf(other), seat)
          )
            ? ['CHESS_ALREADY_PLAYING']
            : []),
        ],
        hindrances: (seat, asker) => [
          ...(isSeeking(seat)
            ? [
                seat === asker
                  ? 'CHESS_ALREADY_LOOKING'
                  : 'CHESS_OPPONENT_LOOKING',
              ]
            : []),
          ...(isElsewhere(seat)
            ? [
                seat === asker
                  ? 'CHESS_REMATCH_ENDED'
                  : 'CHESS_OPPONENT_PLAYING',
              ]
            : []),
        ],
      },
      person,
      deed
    );
  }

  begin(account: Account): Life {
    const life: Life = {
      choice: choiceNamed(account.choice),
      states: [account],
      moves: [],
      recorded: 0,
      inRoom: null,
    };
    this.lives.set(account.id, life);
    return life;
  }

  decided(decision: RoomDecision): void {
    const { before, after, atMs } = decision;
    const game = after === null ? null : matchRoomGame(after);
    const life = game === null ? undefined : this.lives.get(game.id);
    if (game === null || life === undefined) return;
    const account = accountOf(game);
    const news = newsIn(decision);
    if (news.kind === 'told') {
      const earlier = matchRoomGame(before);
      this.told(life, earlier === null ? null : accountOf(earlier), account);
      return;
    }
    if (news.kind === 'other') {
      this.advance(life, account);
      return;
    }
    const { person, request, deed } = news;
    const asking = { person, deed, nowMs: atMs, secrets: NO_SECRETS };
    const earlier = matchRoomGame(before);
    const shown =
      earlier === null
        ? account
        : withRecordedOffer(life, accountOf(earlier), account);
    if (this.applied(life, asking, shown)) this.around.counted(person, request);
    life.inRoom = life.states.length - 1;
  }

  applied(life: Life, asking: Asking, inRoom: Account): boolean {
    const ruling = this.rule(life, asking);
    const expected = ruling.next ?? ruling.settled;
    const actual = clockStoppedIn(truthOf(life), expected, inRoom);
    this.compare(life, expected, actual, {
      person: asking.person,
      deed: asking.deed,
      atMs: asking.nowMs,
      refusals: ruling.refusals,
    });
    this.advance(life, actual);
    if (ruling.next === null) return false;
    life.moves.push(moveKey(asking.person, asking.deed));
    return true;
  }

  compare(
    life: Life,
    expected: Account,
    actual: Account,
    evidence: Readonly<Record<string, unknown>>
  ): void {
    const { position, history, version, underWay } = actual;
    const adopted =
      life.choice.play === 'live'
        ? { ...expected, position, history, version, underWay }
        : expected;
    compareAccounts(
      this.around.doubts,
      { was: truthOf(life), expected: adopted, actual },
      evidence
    );
  }

  catchUp(life: Life, row: MultiplayerGame): boolean {
    const account = accountOf(row);
    const place = placeOf(life, account);
    const isBehind = life.recorded < life.states.length - 1;
    if (!roomDecides(life) && !(isBehind && place >= 0)) return false;
    const { doubts } = this.around;
    const evidence = { record: account, states: life.states };
    if (place < 0)
      doubts.raise({
        invariant: INVARIANT.record,
        claim: 'the record holds a state that its room never decided',
        evidence,
      });
    if (place >= 0 && place < life.recorded)
      doubts.raise({
        invariant: INVARIANT.record,
        claim: 'the record goes back to an earlier state',
        evidence,
      });
    life.recorded = Math.max(place, life.recorded);
    return true;
  }

  advance(life: Life, account: Account): void {
    if (!sameAccount(truthOf(life), account)) life.states.push(account);
  }

  private told(life: Life, before: Account | null, after: Account): void {
    if (before !== null && sameAccount(before, after)) return;
    const { doubts } = this.around;
    const place = placeInRoom(life, after);
    const evidence = { before, after, states: life.states };
    if (place < 0)
      doubts.raise({
        invariant: INVARIANT.oldNews,
        claim: 'a room is told a state that its matched game never had',
        evidence,
      });
    if (place >= 0 && place < (life.inRoom ?? 0))
      doubts.raise({
        invariant: INVARIANT.oldNews,
        claim: 'old news puts a matched game back to an earlier state',
        evidence,
      });
    life.inRoom = Math.max(place, 0);
  }
}
