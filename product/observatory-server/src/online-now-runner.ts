import { onlineNow } from '@product/observatory-shared/online-now-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { listOnlineNow } from './online-now-list';
import type { SyntheticPopulationPortFactory } from './ports';
import { populationForRead, readerOf } from './query-reader';

export function onlineNowRunner(population: SyntheticPopulationPortFactory) {
  return implementQuery(onlineNow, {
    authorize: queryRequires(PERMISSION.observatoryView),
    async run(ctx, { filter }) {
      return {
        entries: await listOnlineNow(
          readerOf(ctx),
          populationForRead(ctx, population),
          { nowMs: ctx.env.now().getTime(), filter }
        ),
      };
    },
  });
}
