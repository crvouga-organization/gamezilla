import type { TableDef } from '@platform/db-schema-shared/define-table';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type { RegisteredGame } from '@platform/turn-game-shared/game-rules';
import type {
  AccountPrivacyContribution,
  AccountPrivacyGuard,
} from './account-privacy';

type TableNamesOf<Tables extends readonly TableDef[]> = Tables[number]['name'];

type TopicMapFor<TableName extends string> = {
  readonly [K in TableName]?: TopicMapEntry;
};

export type ForeignTopicMapEntry = Pick<
  TopicMapEntry,
  'topics' | 'topicsByRow' | 'subscribeTopics' | 'subscribeTopicsForRows'
>;

export type ForeignTopicMap = Readonly<Record<string, ForeignTopicMapEntry>>;

type LoadMutations = () => Promise<readonly Mutation<unknown>[]>;

export type SubManifest<
  Name extends string = string,
  Tables extends readonly TableDef[] = readonly TableDef[],
> = {
  readonly name: Name;
  readonly subs?: readonly SubManifest[];
  readonly tables: Tables;
  readonly topicMap: TopicMapFor<TableNamesOf<Tables>>;
  readonly foreignTopics?: ForeignTopicMap;
  readonly readsForeign?: readonly string[];
  readonly queries: readonly QueryContract[];
  readonly turnGames?: readonly RegisteredGame[];
  readonly puzzlePacksCatalog?: readonly {
    readonly id: string;
    readonly puzzlePacks: PuzzlePacks;
  }[];
  readonly sessionQueries?: readonly string[];
  readonly mutations: LoadMutations;
  readonly accountPrivacy?: AccountPrivacyContribution;
  readonly privacyExclusions?: Readonly<
    Partial<
      Record<
        TableNamesOf<Tables>,
        'configuration' | 'catalogue' | 'privacy-administration'
      >
    >
  >;
  readonly accountPrivacyGuard?: AccountPrivacyGuard;
};

export function defineSub<
  const Name extends string,
  const Tables extends readonly TableDef[],
>(manifest: SubManifest<Name, Tables>): SubManifest<Name, Tables> {
  return manifest;
}
