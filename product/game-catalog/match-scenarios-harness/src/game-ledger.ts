import { present } from '@platform/assert-shared/present';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { RoomDecision } from '@product/command-server-harness/server-rooms';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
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
  isBegunAgain: boolean;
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
  if (intent.kind === 'claim-win' || intent.kind === 'claim-draw')
    return { kind: 'other' };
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

function accountIn(room: RoomDecision['before']): Account | null {
  const game = matchRoomGame(room);
  return game === null ? null : accountOf(game);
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
      isBegunAgain: false,
    };
    this.lives.set(account.id, life);
    return life;
  }

  decided(decision: RoomDecision): void {
    const { before, after, atMs } = decision;
    const now = after === null ? null : accountIn(after);
    const life = now === null ? undefined : this.lives.get(now.id);
    if (now === null || life === undefined) return;
    const earlier = accountIn(before);
    if (earlier === null) life.isBegunAgain = !isUnfinished(life);
    if (life.isBegunAgain) return;
    const news = newsIn(decision);
    if (news.kind === 'told') this.told(life, earlier, now);
    if (news.kind === 'other') this.advance(life, now);
    if (news.kind === 'deed') this.done(life, news, { earlier, now, atMs });
  }

  private done(
    life: Life,
    { person, request, deed }: Extract<RoomNews, { kind: 'deed' }>,
    room: {
      readonly earlier: Account | null;
      readonly now: Account;
      readonly atMs: number;
    }
  ): void {
    const { earlier, now, atMs } = room;
    const asking = { person, deed, nowMs: atMs, secrets: NO_SECRETS };
    const shown =
      earlier === null ? now : withRecordedOffer(life, earlier, now);
    if (this.applied(life, asking, shown)) this.around.counted(person, request);
    life.inRoom = life.states.length - 1;
  }

  emptied(topic: string): void {
    const life = this.all().find(
      (each) => matchRoomTopic(truthOf(each).id) === topic
    );
    if (life === undefined) return;
    life.inRoom = null;
    life.isBegunAgain = false;
    if (isUnfinished(life))
      this.around.doubts.raise({
        invariant: INVARIANT.rooms,
        claim: 'the room of an unfinished matched game is emptied',
        evidence: { states: life.states },
      });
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
