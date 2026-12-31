import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import * as z from 'zod';
import { CATALOGUE_LOAD_QUERY, catalogueLoadId } from './catalogue-load';
import { catalogueNamespaceSchema } from './source-storage';

export const catalogueLoadQuery = defineQuery({
  hydrates: ['chess_puzzle_load'],
  name: CATALOGUE_LOAD_QUERY,
  params: z.object({ namespace: catalogueNamespaceSchema }),
  sampleParams: { namespace: '' },
  limit: 1,
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
  authorize: queryRequires(PERMISSION.puzzlesManage),
  async run(ctx, { namespace }) {
    return {
      chess_puzzle_load: await ctx.db.query(
        sql`SELECT * FROM chess_puzzle_load WHERE id = ${catalogueLoadId(namespace)} ORDER BY id`
      ),
    };
  },
});
