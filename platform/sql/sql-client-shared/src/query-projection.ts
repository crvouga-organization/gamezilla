import type { Value } from '@platform/sql-shared/sql';

type Statement = { readonly sql: string; readonly values: readonly Value[] };
type Row = Record<string, unknown>;

export type QueryProjection =
  | {
      readonly kind: 'hash';
      readonly tables: readonly (readonly [string, Statement])[];
      readonly limit: number;
    }
  | {
      readonly kind: 'watch';
      readonly base: string | null;
      readonly version: string;
    }
  | { readonly kind: 'forget'; readonly base: string };

export type ProjectedQuery = Statement & {
  readonly projection: QueryProjection;
};
export type WatchPatch<T extends Row = Row> = {
  readonly base: string;
  readonly length: number;
  readonly changes: readonly (readonly [number, T | number])[];
};

export type ProjectionResult = Row[] | string | WatchPatch | null;
type Projector = {
  readonly version: () => string;
  readonly read: (query: ProjectedQuery) => Promise<unknown>;
};

const projectors = new WeakMap<object, Projector>();

export function attachQueryProjector(db: object, projector: Projector): void {
  projectors.set(db, projector);
}

export function queryProjector(db: object): Projector | undefined {
  return projectors.get(db);
}
