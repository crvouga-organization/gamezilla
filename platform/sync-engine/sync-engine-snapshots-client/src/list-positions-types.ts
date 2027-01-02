import type { Topic } from '@platform/pubsub-shared/topic';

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

export type RowIds = readonly string[];

export type OwnSave = {
  readonly numbers: Readonly<Record<Topic, string>>;
  readonly rows: RowsByTable<string> | null;
  readonly holds: (list: NamedList, table: string | null) => boolean;
  readonly heldIds?: (list: FollowedList, table: string, ids: RowIds) => RowIds;
};

export type AppliedChange = {
  readonly topic: Topic;
  readonly number: string;
  readonly coversFrom?: string | undefined;
  readonly saves: number;
  readonly rows: RowsByTable<Readonly<Record<string, unknown>>>;
  readonly shownIn: Iterable<string>;
  readonly isComplete: (scope: string) => boolean;
};

export type Moment = { readonly numbers: TopicNumbers; readonly saves: number };
