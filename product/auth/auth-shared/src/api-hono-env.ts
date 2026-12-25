import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';

import type { ApiWorkerBindings } from './api-worker-bindings';
import type { SessionAuth } from './session-middleware';

export type ApiHonoEnv<_TAuthContext = unknown> = {
  Bindings: ApiWorkerBindings;
  Variables: {
    sqlClient: SqlClient;
    sessionAuth: SessionAuth;
    authServer: AuthServerPort;
  };
};
