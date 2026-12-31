import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { accountMutationEnv } from '@product/auth-shared/account-mutation-env';
import type { AccountPrivacyPorts } from './account-context';

export class RecoverAccountData {
  constructor(
    private readonly db: SqlClient,
    private readonly ports: AccountPrivacyPorts
  ) {}
  async execute(restore: (tx: SqlTx) => Promise<void>): Promise<void> {
    await this.db.transaction(async (tx) => {
      const receipts = await tx.query(
        sql<{
          owner_id: string;
          erase_by: string;
        }>`SELECT owner_id, erase_by FROM profile_deletion_receipts WHERE deleted_at IS NULL`
      );
      await restore(tx);
      for (const receipt of receipts) {
        const context = accountMutationEnv(receipt.owner_id, this.ports);
        const managed = wrapMutationDb(tx, context);
        for (const contribution of this.ports.contributions) {
          await contribution.withdraw({ tx: managed.tx, env: context });
          if (Date.parse(String(receipt.erase_by)) <= this.ports.clock.now())
            await contribution.erase(
              { tx: managed.tx, env: context },
              this.ports.rooms
            );
        }
      }
    });
  }
}
