import { present } from '@platform/assert-shared/present';
import type { IntrospectedCatalog } from '@platform/db-schema-shared/types';
import type {
  createFaultController,
  Fault,
} from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ChainVersion, Mutation } from './schema-chain';

export const SIMULATED_ENGINES = ['postgres', 'sqlite'] as const;

export type EngineName = (typeof SIMULATED_ENGINES)[number];

export type WorldArgs = {
  readonly engine: EngineName;
  readonly mutations: readonly Mutation[];
};

export type ColumnFacts = ReadonlyMap<string, string>;

export type CatalogFacts = {
  readonly tables: ReadonlyMap<string, ColumnFacts>;
  readonly indexes: ReadonlySet<string>;
};

type RowFacts = Readonly<Record<string, string | number>>;

export type Outcome = {
  readonly version: number;
  readonly fault: Fault;
  readonly failed: boolean;
  readonly committed: boolean;
  readonly commits: number;
  readonly before: CatalogFacts;
  readonly after: CatalogFacts;
  readonly statements: readonly string[];
  readonly newest: number;
};

export type Reconcile = (world: World, version: number) => Promise<void>;

export type World = {
  readonly engine: EngineName;
  readonly reconcile: Reconcile;
  readonly chain: readonly ChainVersion[];
  readonly controller: ReturnType<typeof createFaultController>;
  readonly client: SqlClient;
  readonly introspect: () => Promise<
    CatalogFacts & { readonly catalog: IntrospectedCatalog }
  >;
  readonly reconciled: Set<number>;
  readonly createdBy: Map<string, number>;
  readonly deployed: Set<number>;
  readonly acked: Map<string, RowFacts>;
  readonly dispose: () => Promise<void>;
  newestInterrupted: number | null;
  nextRow: number;
  previous: CatalogFacts;
  outcome: Outcome | null;
  secondRunStatements: readonly string[] | null;
  readFailure: string | null;
};

export function versionAt(world: World, version: number): ChainVersion {
  return present(world.chain[version], `chain version ${String(version)}`);
}
