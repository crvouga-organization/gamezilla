import { defineContext } from '@platform/solid-context-client/define-context';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';

const SqlClientContext = defineContext<SqlClient>('SqlClient');

export type SqlClientProviderProps = ParentProps<{
  readonly value: SqlClient;
}>;

export const SqlClientProvider: (props: SqlClientProviderProps) => JSX.Element =
  SqlClientContext.Provider;

export function useSqlClient(): SqlClient {
  return SqlClientContext.use();
}
