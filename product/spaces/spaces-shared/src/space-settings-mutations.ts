import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';

import { memberId, spaceIdArgs } from './space-mutation-helpers';
import { requireSpacePermission } from './space-permission';

export const renameSpaceMutation = defineMutation({
  name: 'renameSpace',
  concerns: 'owner',
  args: spaceIdArgs.extend({ title: userTextArg('spaceTitle') }),
  async run({ tx, env }, { spaceId, title }) {
    await requireSpacePermission(tx, env, {
      spaceId,
      permission: PERMISSION.spacesRename,
      message: 'Only the host can rename this space.',
    });
    const nextTitle = title.trim();
    await tx.run(sql`
      UPDATE spaces
      SET title = ${nextTitle || null},
          host_id = ${env.deviceId},
          host_member_id = ${memberId(env)}
      WHERE id = ${spaceId}
    `);
  },
});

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
