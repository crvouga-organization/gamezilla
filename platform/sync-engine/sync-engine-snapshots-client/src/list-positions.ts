import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  compareCheckpoint,
  isContiguousNext,
} from '@platform/sync-engine-shared/push-applied';
import type { SnapshotPosition } from '@platform/sync-engine-shared/v2';

export type TopicNumbers = ReadonlyMap<Topic, string>;

export type RowsByTable<Row> = Readonly<Record<string, readonly Row[]>>;

export type RecalledList = {
  readonly scope: string;
  readonly name: string;
  readonly code: string;
  readonly answeredAtMs: number;
  readonly numbers: TopicNumbers;
};

export type NamedList = { readonly scope: string; readonly name: string };

export type FollowedList = {
  readonly name: string;
  readonly topics: ReadonlySet<Topic>;
};

type RowIds = readonly string[];

export type OwnSave = {
  readonly numbers: Readonly<Record<Topic, string>>;
  readonly rows: RowsByTable<string> | null;
  readonly holds: (list: NamedList, table: string | null) => boolean;
  readonly heldIds?: (list: FollowedList, table: string, ids: RowIds) => RowIds;
};

export type AppliedChange = {
  readonly topic: Topic;
  readonly number: string;
  readonly saves: number;
  readonly rows: RowsByTable<Readonly<Record<string, unknown>>>;
  readonly shownIn: Iterable<string>;
  readonly isComplete: (scope: string) => boolean;
};

export type Moment = { readonly numbers: TopicNumbers; readonly saves: number };

type Numbers = Map<Topic, string>;

type Debt = { readonly save: number; readonly numbers: OwnSave['numbers'] };

type List = {
  readonly name: string;
  topics: ReadonlySet<Topic> | null;
  lastTopics: ReadonlySet<Topic>;
  confirmed: Numbers | null;
  shown: Numbers;
  answeredAtMs: number;
  recalledCode: string | null;
  question: { readonly numbers: Numbers; readonly saves: number } | null;
  readonly owedRows: Map<string, Debt>;
  owedAll: Debt | null;
};

const MOST_LISTS_KNOWN = 1_000;
const NOTHING_SAID = '0';
const NO_TOPICS: ReadonlySet<Topic> = new Set();

function numberIn(numbers: TopicNumbers | null, topic: Topic): string {
  return numbers?.get(topic) ?? NOTHING_SAID;
}

function later(a: string, b: string): string {
  return compareCheckpoint(a, b) < 0 ? b : a;
}

function raise(numbers: Numbers, topic: Topic, number: string): boolean {
  if (compareCheckpoint(number, numberIn(numbers, topic)) <= 0) return false;
  numbers.set(topic, number);
  return true;
}

function step(
  numbers: Numbers | null | undefined,
  topic: Topic,
  number: string
): boolean {
  if (numbers == null) return false;
  if (!isContiguousNext(numberIn(numbers, topic), number)) return false;
  numbers.set(topic, number);
  return true;
}

export function rowKey(table: string, id: unknown): string {
  return `${table}#${String(id)}`;
}

type Books = {
  readonly open: number;
  readonly heard: TopicNumbers;
  readonly spoken: TopicNumbers;
};

function assertBalanced({ open, heard, spoken }: Books): void {
  assert.nonNegativeInteger(open, 'a save ends once');
  for (const [topic, number] of spoken)
    assert.ok(
      compareCheckpoint(number, numberIn(heard, topic)) <= 0,
      'whatever was spoken was heard'
    );
}

export class ListPositions {
  private readonly heard: Numbers = new Map();
  private readonly spoken: Numbers = new Map();
  private readonly doubted: Numbers = new Map();
  private readonly lists = new Map<string, List>();
  private readonly unsaved = new Set<string>();
  // null while the first read is in flight, then its applied snapshot.
  private readonly firstReads = new Map<string, SnapshotPosition | null>();
  private placed: ReadonlySet<Topic> = NO_TOPICS;
  private savesMade = 0;
  private savesOpen = 0;

  constructor(private readonly onChanged: () => void) {}

  private get books(): Books {
    return { open: this.savesOpen, heard: this.heard, spoken: this.spoken };
  }

  get saves(): number {
    return this.savesMade;
  }

  moment(): Moment {
    return { numbers: new Map(this.heard), saves: this.savesMade };
  }

  recall(records: readonly RecalledList[]): void {
    for (const { scope, name, code, answeredAtMs, numbers } of records) {
      const list = this.listOf({ scope, name });
      if (list.confirmed !== null || list.question !== null) continue;
      list.confirmed = new Map(numbers);
      list.lastTopics = new Set(numbers.keys());
      list.answeredAtMs = answeredAtMs;
      list.recalledCode = code;
      for (const [topic, number] of numbers) raise(this.heard, topic, number);
    }
  }

  follow(plan: ReadonlyMap<string, FollowedList>): void {
    for (const scope of this.firstReads.keys()) {
      const next = plan.get(scope);
      const list = this.lists.get(scope);
      if (
        !next ||
        next.name !== list?.name ||
        [...(list.topics ?? NO_TOPICS)].some((topic) => !next.topics.has(topic))
      )
        this.firstReads.delete(scope);
    }
    for (const list of this.lists.values()) list.topics = null;
    for (const [scope, { name, topics }] of plan) {
      const list = this.listOf({ scope, name });
      list.topics = topics;
      list.lastTopics = topics;
    }
  }

  place(positions: TopicNumbers): readonly Topic[] {
    // Only the first placement can corroborate a snapshot. A push or save
    // heard in between still needs reconciliation, even at the same number.
    for (const [scope, position] of this.firstReads) {
      if (!position) continue;
      const { topic, number } = position;
      if (this.heard.has(topic) || positions.get(topic) !== number) continue;
      const list = this.lists.get(scope);
      if (list?.confirmed == null || !list.topics?.has(topic)) continue;
      if (raise(list.confirmed, topic, number)) this.changed(scope);
    }
    this.firstReads.clear();
    const ahead: Topic[] = [];
    for (const [topic, number] of positions) {
      if (raise(this.heard, topic, number)) ahead.push(topic);
      raise(this.spoken, topic, number);
    }
    this.placed = new Set(positions.keys());
    assertBalanced(this.books);
    return ahead;
  }

  seen(positions: TopicNumbers): readonly Topic[] {
    this.firstReads.clear();
    const back = [...positions].filter(([topic, number]) =>
      this.wentBack(topic, number)
    );
    for (const [topic, number] of back) this.takeBack(topic, number);
    return [...back.map(([topic]) => topic), ...this.place(positions)];
  }

  lose(): void {
    this.firstReads.clear();
    this.placed = NO_TOPICS;
    assertBalanced(this.books);
  }

  hear(topic: Topic, number: string): { readonly isMissing: boolean } {
    const last = numberIn(this.spoken, topic);
    const isNew = raise(this.spoken, topic, number);
    raise(this.heard, topic, number);
    const isSkipping = isNew && !isContiguousNext(last, number);
    return { isMissing: isSkipping && this.placed.has(topic) };
  }

  ask(lists: Iterable<NamedList>): void {
    for (const { scope, name } of lists) {
      const list = this.listOf({ scope, name });
      if (list.confirmed === null && list.name === name)
        this.firstReads.set(scope, null);
      else this.firstReads.delete(scope);
      list.question = { numbers: new Map(this.heard), saves: this.savesMade };
    }
  }

  confirm(scope: string, nowMs: number, position?: SnapshotPosition): void {
    const list = this.lists.get(scope);
    const question = list?.question ?? null;
    if (list === undefined || question === null) return;
    const confirmed = question.numbers;
    const initial = this.firstReads.delete(scope);
    const followed = position && list.topics?.has(position.topic);
    if (followed && !confirmed.has(position.topic)) {
      const { topic, number } = position;
      if (this.placed.has(topic)) {
        if (this.heard.get(topic) === number) confirmed.set(topic, number);
      } else if (initial && !this.heard.has(topic)) {
        this.firstReads.set(scope, position);
      }
    }
    for (const [topic, number] of list.confirmed ?? [])
      raise(confirmed, topic, number);
    list.confirmed = confirmed;
    list.shown = new Map(
      [...list.shown].filter(
        ([topic, number]) =>
          compareCheckpoint(number, numberIn(confirmed, topic)) > 0
      )
    );
    list.question = null;
    list.recalledCode = null;
    list.answeredAtMs = nowMs;
    this.settleDebts(list, question.saves);
    this.changed(scope);
  }

  pass(
    topic: Topic,
    number: string,
    isTouched: (list: NamedList) => boolean
  ): void {
    for (const [scope, list] of this.lists) {
      if (isTouched({ scope, name: list.name })) continue;
      step(list.question?.numbers, topic, number);
      if (list.shown.has(topic)) step(list.shown, topic, number);
      if (step(list.confirmed, topic, number)) this.changed(scope);
    }
  }

  applied(change: AppliedChange): void {
    const { topic, number, saves, rows } = change;
    for (const scope of change.shownIn) {
      const list = this.lists.get(scope);
      if (list === undefined || list.confirmed === null) continue;
      const shown = this.shows(list, topic);
      const isCertain =
        compareCheckpoint(shown, numberIn(list.confirmed, topic)) === 0;
      if (isCertain && change.isComplete(scope)) {
        if (step(list.confirmed, topic, number)) this.changed(scope);
      } else if (isContiguousNext(shown, number)) list.shown.set(topic, number);
    }
    this.repay(rows, saves);
  }

  repay(rows: AppliedChange['rows'], saves: number): void {
    const keys = Object.entries(rows).flatMap(([table, images]) =>
      images.map((row) => rowKey(table, row['id']))
    );
    for (const [scope, { owedRows }] of this.lists) {
      const repaid = keys.filter(
        (key) => (owedRows.get(key)?.save ?? Number.POSITIVE_INFINITY) <= saves
      );
      for (const key of repaid) owedRows.delete(key);
      if (repaid.length > 0) this.changed(scope);
    }
  }

  saving(): (saved: OwnSave | null) => { readonly isAlreadyTold: boolean } {
    this.savesOpen += 1;
    return (saved) => {
      this.savesOpen -= 1;
      assertBalanced(this.books);
      if (saved === null) return { isAlreadyTold: false };
      this.owe(saved);
      return {
        isAlreadyTold: Object.entries(saved.numbers).some(
          ([topic, number]) =>
            compareCheckpoint(number, numberIn(this.spoken, topic)) <= 0
        ),
      };
    };
  }

  private owe({ numbers, rows, holds, heldIds }: OwnSave): void {
    assertBalanced(this.books);
    this.savesMade += 1;
    const debt: Debt = { save: this.savesMade, numbers };
    for (const [topic, number] of Object.entries(numbers))
      raise(this.heard, topic, number);
    for (const [scope, list] of this.lists) {
      const named = { scope, name: list.name };
      if (rows === null) {
        if (!holds(named, null)) continue;
        list.owedAll = debt;
        this.changed(scope);
        continue;
      }
      const holder = { name: list.name, topics: list.topics ?? NO_TOPICS };
      for (const [table, ids] of Object.entries(rows)) {
        if (ids.length === 0 || !holds(named, table)) continue;
        const held = heldIds?.(holder, table, ids) ?? ids;
        for (const id of held) list.owedRows.set(rowKey(table, id), debt);
        this.changed(scope);
      }
    }
  }

  isOwedLater(
    topic: Topic,
    number: string,
    row: { readonly table: string; readonly id: unknown }
  ): boolean {
    const key = rowKey(row.table, row.id);
    for (const { owedRows, owedAll } of this.lists.values()) {
      for (const debt of [owedRows.get(key), owedAll]) {
        const own = debt?.numbers[topic];
        if (own !== undefined && compareCheckpoint(own, number) > 0)
          return true;
      }
    }
    return false;
  }

  isNext(topic: Topic, number: string, scopes: Iterable<string>): boolean {
    for (const scope of scopes) {
      const list = this.lists.get(scope);
      if (list === undefined || list.confirmed === null) return false;
      const held = this.shows(list, topic);
      const isAhead = compareCheckpoint(held, number) >= 0;
      if (!isAhead && !isContiguousNext(held, number)) return false;
    }
    return true;
  }

  isAnswered(scope: string): boolean {
    return (this.lists.get(scope)?.confirmed ?? null) !== null;
  }

  isAsking(scope: string): boolean {
    return (this.lists.get(scope)?.question ?? null) !== null;
  }

  recalledCodeOf(scope: string): string | null {
    return this.lists.get(scope)?.recalledCode ?? null;
  }

  answeredAt(scope: string): number {
    return this.lists.get(scope)?.answeredAtMs ?? Number.NEGATIVE_INFINITY;
  }

  isPlanned(scope: string): boolean {
    return (this.lists.get(scope)?.topics ?? null) !== null;
  }

  namesFollowingNone(topics: ReadonlySet<string>): ReadonlySet<string> {
    const known = new Set<string>();
    const following = new Set<string>();
    for (const { name, topics: followed } of this.lists.values()) {
      known.add(name);
      const isApart =
        followed !== null &&
        followed.size > 0 &&
        ![...followed].some((topic) => topics.has(topic));
      if (!isApart) following.add(name);
    }
    return new Set([...known].filter((name) => !following.has(name)));
  }

  isPlaced(scope: string): boolean {
    const topics = [...(this.lists.get(scope)?.topics ?? NO_TOPICS)];
    return topics.length > 0 && topics.every((topic) => this.placed.has(topic));
  }

  isBehind(scope: string): boolean {
    return this.lacks(scope, this.moment(), 'confirmed');
  }

  isLateSince(moment: Moment, scope: string): boolean {
    if (!this.isAnswered(scope) || this.isAskedSince(moment, scope))
      return false;
    return this.lacks(scope, moment, 'shown');
  }

  unanswered(scopes: 'all' | readonly string[]): void {
    for (const scope of scopes === 'all' ? this.lists.keys() : scopes) {
      const list = this.lists.get(scope);
      if (scopes === 'all' || list?.question) this.firstReads.delete(scope);
      if (list !== undefined) list.question = null;
    }
  }

  takeUnsaved(): readonly string[] {
    const scopes = [...this.unsaved];
    this.unsaved.clear();
    return scopes;
  }

  recordOf(scope: string): Omit<RecalledList, 'code'> | null {
    const list = this.lists.get(scope);
    if (this.savesOpen > 0 || list === undefined) return null;
    if (list.confirmed === null || list.owedAll !== null) return null;
    if (list.owedRows.size > 0) return null;
    const { confirmed, name, answeredAtMs, lastTopics } = list;
    if (lastTopics.size === 0) return null;
    const numbers = new Map(
      [...lastTopics].map((topic) => [topic, numberIn(confirmed, topic)])
    );
    return { scope, name, answeredAtMs, numbers };
  }

  forget(scope: string): void {
    this.firstReads.delete(scope);
    this.lists.delete(scope);
    this.unsaved.delete(scope);
  }

  reset(): void {
    this.firstReads.clear();
    this.lists.clear();
    this.unsaved.clear();
    this.heard.clear();
    this.spoken.clear();
    this.doubted.clear();
    this.placed = NO_TOPICS;
    assertBalanced(this.books);
  }

  private wentBack(topic: Topic, number: string): boolean {
    const known = numberIn(this.heard, topic);
    const doubted = numberIn(this.doubted, topic);
    this.doubted.delete(topic);
    if (compareCheckpoint(number, known) >= 0) return false;
    if (compareCheckpoint(number, doubted) < 0) return true;
    this.doubted.set(topic, known);
    return false;
  }

  private takeBack(topic: Topic, number: string): void {
    this.heard.set(topic, number);
    this.spoken.set(topic, number);
    this.savesMade += 1;
    assertBalanced(this.books);
    const debt: Debt = { save: this.savesMade, numbers: {} };
    for (const [scope, list] of this.lists) {
      for (const numbers of [
        list.confirmed,
        list.shown,
        list.question?.numbers,
      ])
        if (numbers?.has(topic) === true) numbers.set(topic, number);
      if (!list.lastTopics.has(topic)) continue;
      list.owedAll = debt;
      this.changed(scope);
    }
  }

  private listOf({ scope, name }: NamedList): List {
    assert.nonEmptyString(scope, 'a list needs a scope');
    const known = this.lists.get(scope);
    if (known !== undefined) return known;
    this.makeRoom();
    const list: List = {
      name,
      topics: null,
      lastTopics: NO_TOPICS,
      confirmed: null,
      shown: new Map(),
      answeredAtMs: Number.NEGATIVE_INFINITY,
      recalledCode: null,
      question: null,
      owedRows: new Map(),
      owedAll: null,
    };
    this.lists.set(scope, list);
    return list;
  }

  private makeRoom(): void {
    if (this.lists.size < MOST_LISTS_KNOWN) return;
    for (const [scope, { topics, question }] of this.lists) {
      if (topics !== null || question !== null) continue;
      this.forget(scope);
      return;
    }
  }

  private shows(list: List, topic: Topic): string {
    return later(numberIn(list.confirmed, topic), numberIn(list.shown, topic));
  }

  private isAskedSince(moment: Moment, scope: string): boolean {
    const list = this.lists.get(scope);
    const question = list?.question ?? null;
    if (question === null || question.saves < moment.saves) return false;
    return [...(list?.topics ?? NO_TOPICS)].every(
      (topic) =>
        compareCheckpoint(
          numberIn(question.numbers, topic),
          numberIn(moment.numbers, topic)
        ) >= 0
    );
  }

  private lacks(
    scope: string,
    moment: Moment,
    what: 'confirmed' | 'shown'
  ): boolean {
    const list = this.lists.get(scope);
    if (list === undefined || list.confirmed === null) return true;
    const { confirmed, owedAll, owedRows, topics } = list;
    if (owedAll !== null && owedAll.save <= moment.saves) return true;
    for (const { save } of owedRows.values())
      if (save <= moment.saves) return true;
    if (!this.isPlaced(scope)) return false;
    return [...(topics ?? NO_TOPICS)].some((topic) => {
      const has =
        what === 'shown' ? this.shows(list, topic) : numberIn(confirmed, topic);
      return compareCheckpoint(has, numberIn(moment.numbers, topic)) < 0;
    });
  }

  private settleDebts(list: List, saves: number): void {
    if (list.owedAll !== null && list.owedAll.save <= saves)
      list.owedAll = null;
    for (const [key, { save }] of list.owedRows)
      if (save <= saves) list.owedRows.delete(key);
  }

  private changed(scope: string): void {
    this.unsaved.add(scope);
    this.onChanged();
  }
}
