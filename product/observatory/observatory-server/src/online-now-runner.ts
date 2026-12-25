import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { onlineNow } from '@product/observatory-shared/online-now-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { listOnlineNow } from './online-now-list';
import { readerOf } from './query-reader';

export function onlineNowRunner() {
  return implementQuery(onlineNow, {
    authorize: queryRequires(PERMISSION.observatoryView),
    async run(ctx) {
      return {
        entries: await listOnlineNow(readerOf(ctx), ctx.env.now().getTime()),
      };
    },
  });
}
