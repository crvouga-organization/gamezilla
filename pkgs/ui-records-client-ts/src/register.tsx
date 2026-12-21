import {
  DataTable,
  type DataTableEmpty,
  type DataTableFilter,
  type DataTablePaging,
  type DataTableSearch,
} from '@pkgs/ui-root-client-ts/data-table';
import { PauseIcon, PlayIcon } from '@pkgs/ui-root-client-ts/icons';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  attributePlan,
  type FactKind,
  type Retrieval,
} from './register-policy';

export { retrieval } from './register-policy';

export type Query = DataTableSearch;
export type Scope<K extends string> = DataTableFilter<K>;
export type Pages = DataTablePaging;

import type { Fact } from './summary';

export type { Fact };
export type NoResults = DataTableEmpty;
export type BatchTask = {
  readonly task: 'pause' | 'resume';
  readonly label: string;
  readonly run: () => void;
  readonly testId?: string;
};
type Attribute<T, Kind extends FactKind> = {
  readonly meaning: Kind;
  readonly key: string;
  readonly label: string;
  readonly describe: (record: T) => JSX.Element;
  readonly sortValue?: (record: T) => string | number;
};
export type Detail<T> = Attribute<T, Exclude<FactKind, 'identity'>>;
export type Schema<T> = readonly [Attribute<T, 'identity'>, ...Detail<T>[]];
type Inspection<T> =
  | {
      readonly inspect: ((record: T) => void) | undefined;
      readonly inspectLabel: (record: T) => string;
    }
  | { readonly inspect?: never; readonly inspectLabel?: never };

type RegisterProps<T, K extends string> = Inspection<T> & {
  readonly label: string;
  readonly schema: Schema<T>;
  readonly identify: (record: T) => string;
  readonly records: readonly T[] | undefined;
  readonly read: Retrieval;
  readonly empty: NoResults;
  readonly order?: {
    readonly key: string;
    readonly direction: 'ascending' | 'descending';
  };
  readonly count?: string | undefined;
  /**
   * On a phone, a record in brief: its whole card (a name, one line of what
   * matters), since a phone has no room for the schema's columns.
   */
  readonly brief: (record: T) => JSX.Element;
  readonly search?: Query;
  readonly filter?: Scope<K>;
  readonly paging?: Pages | undefined;
  readonly facts?: readonly Fact[];
  readonly tasks?: readonly BatchTask[];
  readonly testId?: string;
};
const symbols = { pause: PauseIcon, resume: PlayIcon };

/** Present a typed collection of records according to its schema and available operations. */
export function Register<T, K extends string = string>(
  props: RegisterProps<T, K>
): JSX.Element {
  const columns = createMemo(() =>
    props.schema.map((attribute) => ({
      key: attribute.key,
      header: attribute.label,
      render: attribute.describe,
      sortValue: attribute.sortValue,
      ...attributePlan(attribute.meaning),
    }))
  );
  const actions = createMemo(() =>
    props.tasks?.map((task) => ({
      label: task.label,
      onPress: task.run,
      icon: symbols[task.task],
      testId: task.testId,
    }))
  );
  const read = () => props.read;
  const failure = () => {
    const result = read();
    return 'failure' in result ? result.failure : undefined;
  };
  const active = () => {
    const result = read();
    return 'label' in result ? result.label : undefined;
  };
  return (
    <DataTable<T, K>
      caption={props.label}
      count={props.count}
      columns={columns()}
      rows={props.records}
      rowKey={props.identify}
      onRowPress={props.inspect}
      rowLabel={props.inspectLabel}
      compactRow={props.brief}
      defaultSort={props.order}
      search={props.search}
      filter={props.filter}
      actions={actions()}
      facts={props.facts}
      paging={props.paging}
      loading={active() !== undefined}
      loadingLabel={active() ?? ''}
      failure={failure()}
      empty={props.empty}
      testId={props.testId}
    />
  );
}
