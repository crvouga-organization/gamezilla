import type {
  SqlClient,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import type { AuthUser } from './auth-user';
import type { VerifiedSession } from './verified-session';

export interface AuthServerPort {
  readonly provider: string;
  verifySessionToken(
    token: string,
    tx?: Pick<SqlClient, 'query'>
  ): Promise<VerifiedSession | null>;
  getUser(externalUserId: string, tx?: SqlTx): Promise<AuthUser | null>;
  readonly erasableTables?: readonly string[];
  deleteUser(externalUserId: string, tx: SqlTx): Promise<void>;
  isSyntheticMonitorCredential?(presented: string): Promise<boolean>;
}
