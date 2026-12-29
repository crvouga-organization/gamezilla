import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { contentRulesIn } from '@product/moderation-shared/mutation-content';
import * as z from 'zod';

import { avatarConfigArg, avatarConfigJson } from './avatar-mutation-argument';

export const patchAvatarMutation = defineMutation({
  name: 'patchAvatar',
  concerns: 'owner',
  args: z.object({ avatarConfig: avatarConfigArg }),
  async run({ tx, env }, { avatarConfig }) {
    await tx.run(sql`
      UPDATE profile
      SET avatar_config = ${await avatarConfigJson(avatarConfig, contentRulesIn(env), env.actorId)}
      WHERE id = ${env.actorId}
    `);
  },
});
