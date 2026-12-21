import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';

import { MemberOfSpaceIdsLoader } from './load-member-of-space-ids-sql';

export class MemberOfSpaceIdsService {
  constructor(private readonly tx: SqlTx) {}

  load(myId: string): Promise<string[]> {
    return new Promise<string[]>((resolve) => {
      resolve(new MemberOfSpaceIdsLoader(this.tx).load(myId));
    });
  }
}
