import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';

import { spaceIdArgs } from './space-mutation-helpers';
import { requireSpacePermission } from './space-permission';

export const setSpaceDiscoverableMutation = defineMutation({
  name: 'setSpaceDiscoverable',
  args: spaceIdArgs.extend({ discoverable: z.boolean() }),
  async run({ tx, env }, { spaceId, discoverable }) {
    await requireSpacePermission(tx, env, {
      spaceId,
      permission: PERMISSION.spacesManageMembers,
      message: 'Only the host can change who finds this space.',
    });
    await tx.run(sql`
      UPDATE spaces
      SET discoverable = ${discoverable}
      WHERE id = ${spaceId}
    `);
  },
});
