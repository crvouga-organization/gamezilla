import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';

import {
  decodePuzzleFeedConfig,
  encodePuzzleFeedConfig,
} from './puzzle-feed-config';
import { isPuzzleNamespace, puzzleOwnerKey } from './puzzle-namespace';

const MAX_CONFIG_LENGTH = 4_000;

export const savePuzzleFeedSettingsMutation = defineMutation({
  name: 'savePuzzleFeedSettings',
  concerns: 'owner',
  args: z.object({
    config: z.string().min(2).max(MAX_CONFIG_LENGTH),
    namespace: z
      .string()
      .refine(isPuzzleNamespace, 'not a puzzle namespace')
      .default(''),
  }),
  async run({ tx, env }, args) {
    await requireInMutation({ tx, env }, PERMISSION.puzzlesCustomizeFeed);
    const config = decodePuzzleFeedConfig(args.config);
    if (config === undefined) {
      throw new MutationError(
        'CHESS_FEED_SETTINGS_INVALID',
        'These feed settings could not be read.'
      );
    }
    await tx.run(sql`
      INSERT INTO chess_puzzle_feed_settings (id, owner_id, config)
      VALUES (${puzzleOwnerKey(args.namespace, env.actorId)}, ${env.actorId}, ${encodePuzzleFeedConfig(config)})
      ON CONFLICT (id) DO UPDATE SET config = excluded.config
    `);
  },
});
