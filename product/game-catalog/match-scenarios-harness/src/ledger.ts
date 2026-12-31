import { assert } from '@platform/assert-shared/singleton';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { Reply } from '@product/command-server-harness/command-server';
import type { RoomDecision } from '@product/command-server-harness/server-rooms';
import type { Saver } from '@product/command-server-harness/server-saves';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { MATCH_NOT_IN_ROOM } from '@product/game-matchmaking-shared/match-intent';
import {
  OPPONENT_REPORT_LIMIT,
  OPPONENT_REPORT_TOO_EARLY,
  REPORTS_PER_DAY,
} from '@product/game-matchmaking-shared/match-result-mutations';
import type { Account } from './account';
import { accountOf, isPlayedBy, sameAccount } from './account';
import { choiceNamed, isOffered } from './choices';
import { timeUpAtMs } from './clock-rules';
import type { Doubt, Doubts } from './doubts';
import { createDoubts, INVARIANT } from './doubts';
import type { Facts } from './facts';
import { FIRST_FACTS, secretsOf } from './facts';
import type { Asking, Life } from './game-ledger';
import { GameLedger, isUnfinished, truthOf } from './game-ledger';
import { noticeDoubts } from './notices';
import {
  assignmentDoubts,
  freshDoubts,
  pairingDoubts,
  passedOnDoubts,
  ratingChanges,
  sideDoubts,
  unagreedRematch,
} from './pairing';
import { PEOPLE, spaceOf } from './people';
import type { Deed, Ruling } from './rulings';
import { isRematch, OVER, outcomeLike } from './rulings';

export type Wish =
  | { readonly kind: 'play'; readonly game: string; readonly deed: Deed }
  | { readonly kind: 'renew' }
  | { readonly kind: 'find'; readonly choice: string }
  | {
      readonly kind: 'stop';
      readonly search: string;
      readonly find: string | null;
    }
  | { readonly kind: 'dismiss'; readonly game: string }
  | { readonly kind: 'report'; readonly game: string };

export type Ask = {
  readonly id: string;
  readonly request: string;
  readonly command: string;
  readonly person: string;
  readonly wish: Wish;
  readonly atMs: number;
};

type OpenAsk = Ask & {
  readonly reasons: Set<string>;
  harmless: boolean;
  counted: boolean;
  reply: Reply | null;
};

type Saving = {
  readonly ask: OpenAsk | null;
  readonly before: Facts;
  readonly after: Facts;
  readonly nowMs: number;
  readonly ruling: Ruling | null;
};

const BUSY = 'limit_reached';
const NOT_OVER = 'CHESS_GAME_NOT_OVER';
const GONE = ['CHESS_GAME_UNAVAILABLE', 'NOT_ADMITTED'];
const PAST = [OVER, ...GONE];

function wishedGame(ask: OpenAsk | null): string | null {
  return ask?.wish.kind === 'play' ? ask.wish.game : null;
}

function findKey(person: string, request: string): string {
  return `${person} asks ${request}`;
}

function wronglyRefused(
  { command, counted, reasons }: OpenAsk,
  code: string
): string | null {
  if (!reasons.has(code))
    return counted
      ? `${command} is refused although it counted`
      : `${command} is refused with ${code}, which was not so`;
  return counted && !PAST.includes(code)
    ? `${command} is refused although it counted`
    : null;
}

function wronglyConfirmed({
  command,
  counted,
  harmless,
  reasons,
}: OpenAsk): string | null {
  return counted || harmless
    ? null
    : `${command} is confirmed instead of refused with ${[...reasons].sort().join(' or ')}`;
}

function wronglyAnswered(ask: OpenAsk, reply: Reply): string | null {
  if (reply.kind === 'refused') return wronglyRefused(ask, reply.code);
  return reply.kind === 'applied' ? wronglyConfirmed(ask) : null;
}

function dismissedBy(
  ask: OpenAsk | null
): { readonly person: string; readonly game: string } | null {
  return ask?.wish.kind === 'dismiss'
    ? { person: ask.person, game: ask.wish.game }
    : null;
}

function changesNothing({ next, settled, starts }: Ruling): boolean {
  return next !== null && starts !== true && sameAccount(next, settled);
}

export class MatchLedger {
  readonly doubts: Doubts = createDoubts();
  readonly lives: GameLedger;
  private readonly asks = new Map<string, OpenAsk>();
  private readonly prevented = new Set<string>();
  private facts: Facts = FIRST_FACTS;
  private newsAtMs = 0;

  constructor(
    private readonly games: TurnGames,
    private readonly now: () => number
  ) {
    assert.ok(games.games.length > 0, 'a ledger knows the games it judges');
    this.lives = new GameLedger({
      games,
      doubts: this.doubts,
      isSeeking: (person) => this.facts.searches.has(person),
      counted: (person, request) => {
        const ask = [...this.asks.values()].find(
          (each) => each.person === person && each.request === request
        );
        if (ask !== undefined) ask.counted = true;
      },
    });
  }

  known(): Facts {
    return this.facts;
  }

  quietSinceMs(): number {
    return this.newsAtMs;
  }

  unanswered(): readonly Ask[] {
    return [...this.asks.values()].filter(({ reply }) => reply === null);
  }

  asked(ask: Ask): void {
    const open: OpenAsk = {
      ...ask,
      reasons: new Set(),
      harmless: false,
      counted: false,
      reply: null,
    };
    this.asks.set(ask.id, open);
    this.consider(open);
  }

  answered(id: string, reply: Reply): void {
    const ask = this.asks.get(id);
    if (ask === undefined) return;
    const earlier = ask.reply;
    if (earlier === null) this.consider(ask);
    ask.reply ??= reply;
    const claim =
      earlier === null
        ? wronglyAnswered(ask, reply)
        : this.answeredDifferently(ask, earlier, reply);
    if (claim !== null)
      this.doubts.raise({
        invariant: INVARIANT.answers,
        claim,
        evidence: { ...ask, reasons: [...ask.reasons], reply, earlier },
      });
  }

  private answeredDifferently(
    ask: OpenAsk,
    earlier: Reply,
    reply: Reply
  ): string | null {
    const isSame = JSON.stringify(earlier) === JSON.stringify(reply);
    return isSame || this.foundTheRoomEmptied(ask, reply)
      ? null
      : `${ask.command} is answered differently when it arrives again`;
  }

  private foundTheRoomEmptied({ wish }: OpenAsk, reply: Reply): boolean {
    if (wish.kind !== 'play' || wish.deed.kind !== 'move') return false;
    if (reply.kind !== 'refused' || reply.code !== MATCH_NOT_IN_ROOM)
      return false;
    const life = this.lives.life(wish.game);
    return life !== null && life.inRoom === null && this.isOver(life);
  }

  decided(decision: RoomDecision): void {
    assert.ok(decision.atMs >= this.newsAtMs, 'rooms decide one after another');
    this.lives.decided(decision);
    this.newsAtMs = decision.atMs;
    this.reconsider();
  }

  saved(saver: Saver, after: Facts): void {
    const before = this.facts;
    const nowMs = this.now();
    assert.ok(nowMs >= this.newsAtMs, 'saves follow one another');
    const ask =
      saver.kind === 'command' ? (this.asks.get(saver.id) ?? null) : null;
    const ruling = this.rulingFor(ask, nowMs);
    const saving = { ask, before, after, nowMs, ruling };
    for (const row of after.games.values())
      if (!before.games.has(row.id)) this.began(row, saving);
    for (const row of after.games.values()) {
      const was = before.games.get(row.id);
      if (was !== undefined) this.changed(was, row, saving);
    }
    for (const person of PEOPLE) this.searched(person, saving);
    if (ask !== null) this.withdrawn(ask);
    this.raiseAll([
      ...this.ratingDoubts(saving),
      ...noticeDoubts(before, after, dismissedBy(ask)),
    ]);
    this.facts = after;
    this.reconsider();
  }

  private withdrawn({ person, wish }: OpenAsk): void {
    if (wish.kind === 'stop' && wish.find !== null)
      this.prevented.add(findKey(person, wish.find));
  }

  private raiseAll(doubts: readonly Doubt[]): void {
    for (const doubt of doubts) this.doubts.raise(doubt);
  }

  private reconsider(): void {
    for (const ask of this.asks.values())
      if (ask.reply === null) this.consider(ask);
  }

  private askingOf(ask: OpenAsk, nowMs: number): Asking | null {
    return ask.wish.kind === 'play'
      ? {
          person: ask.person,
          deed: ask.wish.deed,
          nowMs,
          secrets: secretsOf(this.facts, ask.wish.game),
        }
      : null;
  }

  private rulingFor(ask: OpenAsk | null, nowMs: number): Ruling | null {
    const life = this.lives.life(wishedGame(ask) ?? '');
    const asking = ask === null ? null : this.askingOf(ask, nowMs);
    return life === null || asking === null
      ? null
      : this.lives.rule(life, asking);
  }

  private consider(ask: OpenAsk): void {
    const { wish } = ask;
    if (wish.kind === 'dismiss' || wish.kind === 'renew') ask.harmless = true;
    if (wish.kind === 'find') this.considerFind(ask, wish.choice);
    if (wish.kind === 'stop') {
      if (this.facts.searches.get(ask.person)?.id !== wish.search)
        ask.reasons.add('CHESS_NO_SEARCH');
      if (wish.find !== null) ask.harmless = true;
    }
    if (wish.kind === 'report') this.considerReport(ask, wish.game);
    if (wish.kind === 'play') this.considerPlay(ask, wish.game);
  }

  private considerReport(ask: OpenAsk, game: string): void {
    const life = this.lives.life(game);
    assert.ok(life !== null, 'only a game that began can be reported');
    if (this.lives.livesOf(ask.person).length > REPORTS_PER_DAY)
      ask.reasons.add(OPPONENT_REPORT_LIMIT);
    const ending = life.states[life.recorded]?.ending ?? null;
    if (ending === null || ending.outcome === 'aborted')
      ask.reasons.add(OPPONENT_REPORT_TOO_EARLY);
    else ask.harmless = true;
  }

  private considerPlay(ask: OpenAsk, game: string): void {
    const life = this.lives.life(game);
    if (life === null || this.lives.livesOf(ask.person).at(-1) !== life)
      for (const reason of GONE) ask.reasons.add(reason);
    const asking = this.askingOf(ask, this.now());
    if (life !== null && asking !== null) this.judgePlay(ask, life, asking);
  }

  private judgePlay(ask: OpenAsk, life: Life, asking: Asking): void {
    const ruling = this.lives.rule(life, asking);
    for (const refusal of ruling.refusals) ask.reasons.add(refusal);
    if (asking.deed.kind === 'move' && this.isOver(life))
      ask.reasons.add(MATCH_NOT_IN_ROOM);
    if (changesNothing(ruling) || this.lives.isRepeated(life, asking))
      ask.harmless = true;
    if (isRematch(asking.deed) && this.isStillRecording(life))
      ask.reasons.add(NOT_OVER);
  }

  private isOver(life: Life): boolean {
    const { choice } = life;
    const upAtMs =
      choice.turnMs === null ? timeUpAtMs(truthOf(life), choice.clock) : null;
    return !isUnfinished(life) || (upAtMs !== null && this.now() >= upAtMs);
  }

  private isStillRecording(life: Life): boolean {
    return this.isOver(life) && life.states[life.recorded]?.ending === null;
  }

  private considerFind(ask: OpenAsk, choice: string): void {
    const { person, reasons, request } = ask;
    if (this.facts.searches.has(person)) reasons.add('CHESS_ALREADY_LOOKING');
    if (this.prevented.has(findKey(person, request)))
      reasons.add('CHESS_UNAVAILABLE');
    if (!isOffered(choice)) reasons.add('CHESS_TIME_CONTROL_NOT_OFFERED');
    const isBusy = this.lives
      .livesOf(person)
      .some(
        (life) =>
          isPlayedBy(truthOf(life), person) || this.isStillRecording(life)
      );
    if (isBusy) reasons.add(BUSY);
  }

  private began(row: MultiplayerGame, saving: Saving): void {
    const account = accountOf(row);
    assert.ok(this.lives.life(account.id) === null, 'a game begins once');
    const { ask, nowMs } = saving;
    const choice = choiceNamed(account.choice);
    this.newsAtMs = nowMs;
    this.raiseAll([
      ...freshDoubts(account, choice, { games: this.games, nowMs }),
      ...(account.rematchOf === null
        ? this.foundDoubts(account, saving)
        : this.rematchDoubts(account, saving)),
      ...account.seats.flatMap((seat) =>
        this.playingTwice(seat, 'is put into a second unfinished matched game')
      ),
    ]);
    this.lives.begin(account);
    if (account.rematchOf !== null && ask !== null) ask.counted = true;
  }

  private foundDoubts(
    account: Account,
    { before, after, nowMs }: Saving
  ): readonly Doubt[] {
    const { pool } = choiceNamed(account.choice);
    return [
      ...pairingDoubts(account, before, { pool, nowMs }),
      ...assignmentDoubts(account, before, after),
      ...sideDoubts(account, this.lives.all().map(truthOf)),
    ];
  }

  private rematchDoubts(
    account: Account,
    { ask, ruling }: Saving
  ): readonly Doubt[] {
    const life = this.lives.life(account.rematchOf ?? '');
    const earlier = life === null ? null : truthOf(life);
    const everybodyAgreed =
      ruling?.starts === true && wishedGame(ask) === account.rematchOf;
    return earlier === null || !everybodyAgreed
      ? [unagreedRematch(account, earlier)]
      : passedOnDoubts(account, earlier);
  }

  private playingTwice(person: string, what: string): readonly Doubt[] {
    const other = this.lives
      .livesOf(person)
      .find((life) => isPlayedBy(truthOf(life), person) && !this.isOver(life));
    return other === undefined
      ? []
      : [
          {
            invariant: INVARIANT.oneGame,
            claim: `somebody who is still playing ${what}`,
            evidence: { person, plays: truthOf(other) },
          },
        ];
  }

  private changed(
    was: MultiplayerGame,
    row: MultiplayerGame,
    saving: Saving
  ): void {
    assert.ok(was.id === row.id, 'a game stays the same game');
    const actual = accountOf(row);
    const life = this.lives.life(row.id);
    if (life === null || sameAccount(accountOf(was), actual)) return;
    this.newsAtMs = saving.nowMs;
    if (this.lives.catchUp(life, row)) return;
    if (wishedGame(saving.ask) === row.id)
      this.changedByAsking(life, actual, saving);
    else this.changedAside(life, actual, saving);
    this.lives.advance(life, actual);
    life.recorded = life.states.length - 1;
  }

  private changedByAsking(
    life: Life,
    actual: Account,
    { ask, ruling, nowMs }: Saving
  ): void {
    const expected =
      ruling === null ? truthOf(life) : outcomeLike(ruling, actual);
    this.lives.compare(life, expected, actual, {
      by: ask,
      atMs: nowMs,
      refusals: ruling?.refusals,
    });
    if (ask !== null && ruling?.next != null) ask.counted = true;
  }

  private changedAside(
    life: Life,
    actual: Account,
    { ask, nowMs }: Saving
  ): void {
    const ruling = this.lives.rule(life, {
      person: '',
      deed: { kind: 'sync' },
      nowMs,
      secrets: secretsOf(this.facts, actual.id),
    });
    const settled = outcomeLike(ruling, actual);
    const expected =
      ask?.wish.kind === 'find' && settled.seats.includes(ask.person)
        ? { ...settled, rematchBy: [] }
        : settled;
    this.lives.compare(life, expected, actual, { by: ask, atMs: nowMs });
  }

  private searched(person: string, saving: Saving): void {
    const { ask, before, after } = saving;
    const was = before.searches.get(person);
    const is = after.searches.get(person);
    if (is && (is.space !== spaceOf(person) || is.expires <= is.sinceMs)) {
      this.doubts.raise({
        invariant: INVARIANT.searchEnds,
        claim: 'a search lacks a live lease in its own space',
        evidence: { person, search: is },
      });
    }
    if (was?.id === is?.id) return;
    const own = ask?.person === person ? ask : null;
    if (is !== undefined) this.raiseAll(this.beginningSearch(person, own));
    if (was === undefined) return;
    this.checkSearchExit(person, saving, own, was);
  }

  private checkSearchExit(
    person: string,
    { before, after, nowMs, ask }: Saving,
    own: OpenAsk | null,
    was: { readonly id: string; readonly expires: number }
  ): void {
    const isPaired = [...after.games.values()].some(
      (row) =>
        !before.games.has(row.id) && accountOf(row).seats.includes(person)
    );
    const isStopped = own?.wish.kind === 'stop' && own.wish.search === was.id;
    if (isStopped && own !== null) own.counted = true;
    if (isPaired && was.expires <= nowMs)
      this.doubts.raise({
        invariant: INVARIANT.searchEnds,
        claim: 'an expired search was paired',
        evidence: { person, search: was, nowMs },
      });
    if (!isPaired && !isStopped && was.expires > nowMs)
      this.doubts.raise({
        invariant: INVARIANT.searchEnds,
        claim: 'a search ends without a matched game and without being stopped',
        evidence: { person, search: was, by: ask },
      });
  }

  private beginningSearch(
    person: string,
    own: OpenAsk | null
  ): readonly Doubt[] {
    const invariant = INVARIANT.searchEnds;
    const evidence = { person, by: own };
    if (own?.wish.kind !== 'find')
      return [
        {
          invariant,
          claim: 'a search begins although its person did not ask for it',
          evidence,
        },
      ];
    own.counted = true;
    return [
      ...(this.prevented.has(findKey(person, own.request))
        ? [
            {
              invariant,
              claim: 'a search begins although it was withdrawn before',
              evidence,
            },
          ]
        : []),
      ...this.playingTwice(person, 'begins a search'),
    ];
  }

  private ratingDoubts({ before, after }: Saving): readonly Doubt[] {
    const finished = [...after.games.values()]
      .filter(({ id, outcome }) => {
        const was = before.games.get(id)?.outcome;
        return (
          was === 'ongoing' && outcome !== 'ongoing' && outcome !== 'aborted'
        );
      })
      .map((row) => {
        const account = accountOf(row);
        return { account, pool: choiceNamed(account.choice).pool };
      });
    return ratingChanges(before, after, finished);
  }
}
