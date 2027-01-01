import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Timers } from '@platform/clock-shared/types';
import type {
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { Turns } from '@platform/sync-engine-snapshots-client/ask-in-turn';
import {
  ListPositions,
  type Moment,
  type NamedList,
  type RecalledList,
  type TopicNumbers,
} from '@platform/sync-engine-snapshots-client/list-positions';
import { createLookSchedule } from '@platform/sync-engine-snapshots-client/look-schedule';
import { queryCodeOf } from '@platform/sync-engine-snapshots-client/query-statements';
import { FOREGROUND_RECONCILE_FRESH_MS } from '@platform/sync-engine-snapshots-client/reconcile-tick';
import type { AskedPositions } from './subscription-runtime-sweep';

const LINK_PATIENCE_MS = 3_000;
const MESSAGE_GRACE_MS = 1_000;
const TICKS_AWAY_AT_MOST = 2;
const TICKS_UNSURE_AT_MOST = 20;
const TRUSTED_FOR_MS = 7 * 24 * 60 * 60 * 1_000;

export type LiveLink = {
  readonly state: () => 'opening' | 'open' | 'closed';
  readonly covers: (scope: string) => boolean;
  readonly canLook: () => boolean;
  readonly look: (how: 'now' | 'patiently') => Promise<boolean>;
  readonly returnWithinMs: () => number;
};

export type ListOnDevice = {
  readonly scope: string;
  readonly validatedAtMs: number;
};

export type WatchedList = NamedList & { readonly isWatched: boolean };

type ListChecksOptions = {
  readonly timers: Timers;
  readonly now: () => number;
  readonly random: () => number;
  readonly tickMs: number;
  readonly registry: QueryRegistry | undefined;
  readonly lists: () => readonly WatchedList[];
  readonly ask: (scopes: readonly string[]) => void;
  readonly settle: (scopes: readonly string[]) => void;
  readonly leaveUnasked: (scopes: readonly string[]) => void;
  readonly onPositionsChanged: () => void;
  readonly onTick: () => void;
  readonly expectsLink?: (() => boolean) | undefined;
};

type Verdict = 'asking' | 'ask' | 'wait' | 'settle' | 'leaveUnasked';
type Verdicts = Readonly<Record<Verdict, string[]>>;

function isAnnounced(query: QueryContract | undefined): boolean {
  if (query === undefined || isResultQuery(query)) return false;
  return query.changesWith !== undefined;
}

function keepsForMs(query: QueryContract | undefined): number {
  if (query === undefined) return FOREGROUND_RECONCILE_FRESH_MS;
  if (isResultQuery(query))
    return Math.min(FOREGROUND_RECONCILE_FRESH_MS, query.staleAfterMs);
  return isAnnounced(query)
    ? Math.min(TRUSTED_FOR_MS, query.trustedForMs ?? TRUSTED_FOR_MS)
    : FOREGROUND_RECONCILE_FRESH_MS;
}

type CheckFacts = {
  readonly isPatient: boolean;
  readonly waiting: number;
  readonly isOut: boolean;
  readonly wasLost: boolean;
};

function assertChecked(facts: CheckFacts): void {
  assert.equals(
    facts.isPatient,
    facts.waiting > 0,
    'what waits for the link is asked after a while'
  );
  assert.ok(!facts.isOut || facts.wasLost, 'only a lost link is an outage');
}

export class ListChecks {
  readonly positions: ListPositions;
  readonly asked: AskedPositions = {
    asking: (lists) => this.positions.ask(lists),
    confirmed: (scope, position) => {
      this.positions.confirm(scope, this.options.now(), position);
      this.onDevice.set(scope, this.options.now());
    },
    denied: (scope) => this.forget(scope),
  };
  private readonly looks = createLookSchedule();
  private readonly turns: Turns;
  private readonly waiting = new Set<string>();
  private readonly onDevice = new Map<string, number>();
  private readonly unsureTicks = new Map<string, number>();
  private readonly patience: Reminder;
  private readonly grace: Reminder;
  private lastTick: Moment = { numbers: new Map(), saves: 0 };
  private graceSince = this.lastTick;
  private schemaVersion = '';
  private link: LiveLink | null = null;
  private isExpecting = false;
  private looking: Promise<void> | null = null;
  private isOutOfPatience = false;
  private isOutageAsked = false;
  private lostAtMs: number | null = null;
  private isCheckOwed = false;

  constructor(private readonly options: ListChecksOptions) {
    const { timers } = options;
    this.patience = createReminder(timers, () => this.losePatience());
    this.grace = createReminder(timers, () => this.endGrace());
    this.positions = new ListPositions(options.onPositionsChanged);
    this.turns = new Turns({
      timers: options.timers,
      now: options.now,
      random: options.random,
      withinMs: () => this.link?.returnWithinMs() ?? 0,
      answeredAt: (scope) => this.positions.answeredAt(scope),
      ask: options.ask,
    });
    assertChecked(this.facts);
  }

  get facts(): CheckFacts {
    return {
      isPatient: this.patience.isSet(),
      waiting: this.waiting.size,
      isOut: this.isOutageAsked,
      wasLost: this.lostAtMs !== null,
    };
  }

  recall(stored: {
    readonly schemaVersion: string;
    readonly lists: readonly RecalledList[];
    readonly onDevice: readonly ListOnDevice[];
  }): void {
    this.schemaVersion = stored.schemaVersion;
    this.positions.recall(
      stored.lists.filter(({ name }) => isAnnounced(this.queryOf(name)))
    );
    for (const { scope, validatedAtMs } of stored.onDevice)
      this.onDevice.set(scope, validatedAtMs);
    assertChecked(this.facts);
  }

  recordOf(scope: string): RecalledList | null {
    const record = this.positions.recordOf(scope);
    if (record === null || !isAnnounced(this.queryOf(record.name))) return null;
    const code = this.codeOf(record.name);
    return code === null ? null : { ...record, code };
  }

  expectLink(): void {
    if (this.link !== null) return;
    this.isExpecting = true;
    this.noteLink();
    assertChecked(this.facts);
  }

  setLink(link: LiveLink | null): void {
    this.link = link;
    this.isExpecting = false;
    this.isOutOfPatience = false;
    if (link === null) this.positions.lose();
    this.noteLink();
    assertChecked(this.facts);
  }

  linkChanged(lists: 'all' | readonly string[] = []): void {
    this.noteLink();
    this.check(lists === 'all' ? 'all' : [...this.waiting, ...lists]);
  }

  place(numbers: TopicNumbers): void {
    if (this.positions.place(numbers).length > 0) this.checkSoon();
  }

  seen(numbers: TopicNumbers): void {
    if (this.positions.seen(numbers).length > 0) this.checkSoon();
  }

  check(scopes: 'all' | readonly string[]): void {
    if (scopes.length === 0) return;
    const wanted = scopes === 'all' ? null : new Set(scopes);
    const { ask, leaveUnasked, settle, wait } = this.judgeAll(wanted);
    this.keepWaiting(wanted, wait);
    this.turns.forget(ask);
    if (ask.length > 0) this.options.ask(ask);
    if (settle.length > 0) this.options.settle(settle);
    if (leaveUnasked.length > 0) this.options.leaveUnasked(leaveUnasked);
  }

  private judgeAll(wanted: ReadonlySet<string> | null): Verdicts {
    const found: Verdicts = {
      asking: [],
      ask: [],
      wait: [],
      settle: [],
      leaveUnasked: [],
    };
    for (const list of this.options.lists()) {
      if (wanted !== null && !wanted.has(list.scope)) continue;
      found[this.judge(list)].push(list.scope);
    }
    return found;
  }

  private keepWaiting(
    judged: ReadonlySet<string> | null,
    scopes: readonly string[]
  ): void {
    if (judged === null) this.waiting.clear();
    for (const scope of judged ?? []) this.waiting.delete(scope);
    for (const scope of scopes) this.waiting.add(scope);
    if (this.waiting.size === 0) this.patience.clear();
    else this.patience.setIn(LINK_PATIENCE_MS);
    assertChecked(this.facts);
  }

  takesTurns(): boolean {
    return (this.link?.returnWithinMs() ?? 0) > 0;
  }

  askInTurn(scopes: readonly string[]): void {
    if (scopes.length > 0) this.turns.take(scopes);
  }

  asksEnded(scopes: readonly string[]): void {
    this.positions.unanswered(scopes);
  }

  lost({ missing }: { readonly missing: readonly string[] }): void {
    for (const scope of missing) this.forget(scope);
    this.check(missing);
  }

  returnFailed(): void {
    if (this.lostAtMs === null || this.isOutageAsked) return;
    this.isOutageAsked = true;
    assertChecked(this.facts);
    const [first] = this.options.lists();
    if (first !== undefined) this.options.ask([first.scope]);
  }

  canLook(): boolean {
    return this.link?.canLook() === true;
  }

  async catchUp(): Promise<void> {
    this.looks.somethingHappened();
    this.askLateSince(this.positions.moment());
    const looking = this.lookNow();
    this.check('all');
    await looking;
  }

  somethingHappened(): void {
    this.looks.somethingHappened();
  }

  untouchedBy(topics: ReadonlySet<string> | null): ReadonlySet<string> {
    if (topics === null) return new Set();
    return new Set(
      [...this.positions.namesFollowingNone(topics)].filter((name) =>
        isAnnounced(this.queryOf(name))
      )
    );
  }

  covers(scope: string): boolean {
    const { link, lostAtMs } = this;
    if (link === null || !link.covers(scope)) return false;
    if (lostAtMs === null) return true;
    const awayMs = this.options.now() - lostAtMs;
    const graceMs = TICKS_AWAY_AT_MOST * this.options.tickMs;
    return awayMs >= 0 && awayMs < graceMs + link.returnWithinMs();
  }

  keepsCurrent({ scope, name }: NamedList): boolean {
    return isAnnounced(this.queryOf(name)) && this.positions.isPlaced(scope);
  }

  dueAtTick(): readonly string[] {
    const due = this.options.lists().filter(({ scope }) => this.isDue(scope));
    const moment = this.positions.moment();
    assert.ok(
      moment.saves >= this.lastTick.saves,
      'what was saved is never taken back'
    );
    this.lastTick = moment;
    this.lookPatiently();
    this.options.onTick();
    return due.map(({ scope }) => scope);
  }

  checkSoon(): void {
    if (this.grace.isSet()) {
      this.isCheckOwed = true;
      return;
    }
    assert.ok(!this.isCheckOwed, 'one wait for messages follows another');
    this.graceSince = this.positions.moment();
    this.grace.setIn(MESSAGE_GRACE_MS);
  }

  private endGrace(): void {
    assert.ok(!this.grace.isSet(), 'a wait for messages ends once');
    const isOwed = this.isCheckOwed;
    this.isCheckOwed = false;
    this.askLateSince(this.graceSince);
    if (isOwed) this.checkSoon();
  }

  stop(): void {
    this.positions.unanswered('all');
    this.turns.stop();
    this.patience.clear();
    this.waiting.clear();
    this.grace.clear();
    this.isCheckOwed = false;
    this.isExpecting = false;
    this.isOutOfPatience = false;
    this.isOutageAsked = false;
    this.lostAtMs = null;
    assertChecked(this.facts);
  }

  reset(): void {
    this.positions.reset();
    this.onDevice.clear();
    this.unsureTicks.clear();
  }

  forget(scope: string): void {
    this.positions.forget(scope);
    this.onDevice.delete(scope);
  }

  private queryOf(name: string): QueryContract | undefined {
    return this.options.registry?.[name];
  }

  private codeOf(name: string): string | null {
    const query = this.queryOf(name);
    if (query === undefined || isResultQuery(query)) return null;
    const code = queryCodeOf(query);
    return code === null ? null : `${this.schemaVersion}:${code}`;
  }

  private stateOfLink(): 'opening' | 'open' | 'closed' {
    if (this.isExpecting) return 'opening';
    const state = this.link?.state() ?? 'closed';
    return state === 'closed' && this.looking !== null ? 'opening' : state;
  }

  private noteLink(): void {
    if (this.stateOfLink() === 'open') {
      this.lostAtMs = null;
      this.isOutOfPatience = false;
      this.isOutageAsked = false;
    } else this.lostAtMs ??= this.options.now();
    assert.equals(
      this.lostAtMs === null,
      this.stateOfLink() === 'open',
      'a link is open or was lost at some moment'
    );
  }

  expectsLink(): boolean {
    return this.options.expectsLink?.() ?? true;
  }

  resume(isFresh: boolean): boolean {
    if (this.canLook()) {
      void this.catchUp();
      return true;
    }
    if (!this.expectsLink()) {
      this.check('all');
      return true;
    }
    return isFresh;
  }

  private judge(list: WatchedList): Verdict {
    if (this.isRestingResult(list)) return 'leaveUnasked';
    if (this.positions.isAsking(list.scope)) return 'asking';
    return this.expectsLink()
      ? this.judgeWithLink(list)
      : this.judgeWithoutLink(list);
  }

  private judgeWithLink(list: WatchedList): Verdict {
    const { scope } = list;
    const state = this.stateOfLink();
    if (!this.isKnown(scope) || this.isOutOfPatience || state === 'closed')
      return 'ask';
    if (state === 'opening' || this.looking !== null) return 'wait';
    if (!this.positions.isPlanned(scope)) return 'wait';
    return this.isCurrent(list) ? 'settle' : 'ask';
  }

  private judgeWithoutLink({ scope, name }: WatchedList): Verdict {
    if (!this.isKnown(scope)) return 'ask';
    const recalled = this.positions.recalledCodeOf(scope);
    if (recalled !== null && recalled !== this.codeOf(name)) return 'ask';
    const snapshotAt = this.onDevice.get(scope);
    const answeredAt = this.positions.isAnswered(scope)
      ? this.positions.answeredAt(scope)
      : snapshotAt;
    if (answeredAt === undefined) return 'ask';
    const checkedAt = Math.max(answeredAt, snapshotAt ?? answeredAt);
    if (
      this.isWithin(answeredAt, keepsForMs(this.queryOf(name))) &&
      this.isWithin(checkedAt, FOREGROUND_RECONCILE_FRESH_MS)
    )
      return 'settle';
    return this.isOutOfPatience ? 'ask' : 'wait';
  }

  private isKnown(scope: string): boolean {
    return this.positions.isAnswered(scope) || this.onDevice.has(scope);
  }

  private isRestingResult({ scope, name, isWatched }: WatchedList): boolean {
    const query = this.queryOf(name);
    if (isWatched || query === undefined || !isResultQuery(query)) return false;
    const validatedAtMs = this.onDevice.get(scope);
    return (
      validatedAtMs !== undefined &&
      this.isWithin(validatedAtMs, TRUSTED_FOR_MS)
    );
  }

  private isWithin(sinceMs: number, limitMs: number): boolean {
    const passedMs = this.options.now() - sinceMs;
    return passedMs >= 0 && passedMs < limitMs;
  }

  private isCurrent({ scope, name }: NamedList): boolean {
    const { positions } = this;
    const recalled = positions.recalledCodeOf(scope);
    if (recalled !== null && recalled !== this.codeOf(name)) return false;
    return (
      positions.isPlaced(scope) &&
      this.isWithin(
        positions.answeredAt(scope),
        keepsForMs(this.queryOf(name))
      ) &&
      !positions.isBehind(scope)
    );
  }

  private isLateSince(since: Moment, scope: string): boolean {
    return !this.turns.waits(scope) && this.positions.isLateSince(since, scope);
  }

  private isDue(scope: string): boolean {
    const { positions } = this;
    if (this.isLateSince(this.lastTick, scope)) return true;
    if (!positions.isAnswered(scope) || !positions.isBehind(scope)) {
      this.unsureTicks.delete(scope);
      return false;
    }
    const ticks = (this.unsureTicks.get(scope) ?? 0) + 1;
    this.unsureTicks.set(scope, ticks % TICKS_UNSURE_AT_MOST);
    return ticks === TICKS_UNSURE_AT_MOST;
  }

  private askLateSince(since: Moment): void {
    const late = this.options
      .lists()
      .map(({ scope }) => scope)
      .filter((scope) => this.isLateSince(since, scope));
    if (late.length > 0) this.options.ask(late);
  }

  private lookNow(): Promise<void> {
    const { link } = this;
    if (link === null) return Promise.resolve();
    assert.ok(!this.isExpecting, 'a link that is there is not expected');
    const looked = (): void => {
      this.looking = null;
      this.linkChanged();
    };
    this.looking ??= link.look('now').then(looked, looked);
    return this.looking;
  }

  private lookPatiently(): void {
    const { link } = this;
    if (link === null || link.state() !== 'open' || !link.canLook()) return;
    const { tickMs } = this.options;
    assert.positive(tickMs, 'ticks are some time apart');
    const ticksForEveryone = Math.ceil((2 * link.returnWithinMs()) / tickMs);
    if (!this.looks.isDue(ticksForEveryone)) return;
    void link.look('patiently').catch(() => false);
  }

  private losePatience(): void {
    assert.positive(this.waiting.size, 'only what waits needs patience');
    this.isOutOfPatience = true;
    this.check([...this.waiting]);
    this.noteLink();
  }
}
