import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import { APPEARANCE_THEMES } from '@product/permissions-shared/appearance-themes';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { spaceDeviceInControl } from '@product/spaces-device-shared/space-device-in-control';
import {
  type SpaceDeviceControl,
  spaceDeviceControlFor,
} from '@product/spaces-device-shared/space-device-state';
import * as z from 'zod';

import { memberId, spaceIdArgs } from './space-mutation-helpers';
import { requireSpacePermission } from './space-permission';
import { spaceRoomTopic } from './space-room-topic';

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

async function inControl(
  env: MutationEnv,
  spaceId: string,
  proof: SpaceDeviceControl | undefined
): Promise<boolean> {
  if (env.serverNow === undefined) return true;
  if (env.rooms === undefined || proof === undefined) return false;
  const state = await env.rooms.read(spaceRoomTopic(spaceId));
  const current = spaceDeviceControlFor(state, env.actorId);
  return (
    spaceDeviceInControl(current, proof.clientId) &&
    current?.token === proof.token
  );
}

export const setSpaceThemeMutation = defineMutation({
  name: 'setSpaceTheme',
  args: spaceIdArgs.extend({
    theme: z.enum(APPEARANCE_THEMES),
    spaceControl: z
      .object({
        clientId: z.string().min(1),
        token: z.string().min(1),
      })
      .optional(),
  }),
  async run({ tx, env }, { spaceId, theme, spaceControl }) {
    const reset = theme === 'default';
    await requireSpacePermission(
      tx,
      { ...env, now: env.serverNow ?? env.now },
      {
        spaceId,
        permission: reset
          ? PERMISSION.spacesManageMembers
          : PERMISSION.spacesApplyTheme,
        spaceInControl: await inControl(env, spaceId, spaceControl),
        message: 'You cannot change the theme of this space.',
      }
    );
    await tx.run(sql`
      UPDATE spaces
      SET theme = ${reset ? null : theme},
          theme_host_id = ${reset ? null : memberId(env)}
      WHERE id = ${spaceId}
    `);
  },
});
