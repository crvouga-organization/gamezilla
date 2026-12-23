import { useClientEnv } from '@product/app-env-client/client-env-context';
import { NotebookStoreProvider } from '@platform/harness-console-client/notebook-store-context';
import { SqlNotebookPane } from '@platform/harness-console-client/sql-notebook-pane';
import { useSqlClient } from '@platform/sql-client-client/solid';
import type { JSX } from '@solidjs/web';
import { ClientSqlScreenView } from './client-sql-screen-view';

export default function ClientSqlRoute(): JSX.Element {
  const sqlClient = useSqlClient();
  const env = useClientEnv();
  return (
    <NotebookStoreProvider
      store={env.objectStore.withPrefix('client-notebooks/')}
    >
      <ClientSqlScreenView
        notebook={<SqlNotebookPane sqlClient={sqlClient} nodeId="client" />}
      />
    </NotebookStoreProvider>
  );
}
