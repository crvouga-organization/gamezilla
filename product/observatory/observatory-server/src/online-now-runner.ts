import { onlineNow } from '@libs/observatory-shared-ts/online-now-query';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';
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
