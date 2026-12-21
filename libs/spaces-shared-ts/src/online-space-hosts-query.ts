import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';

export const ONLINE_SPACE_HOSTS_LIMIT = 200;

export const ONLINE_SPACE_HOSTS_REFRESH_MS = 5_000;

export const onlineSpaceHostsResultSchema = z.object({
  spaceIds: z.array(z.string().min(1)).max(ONLINE_SPACE_HOSTS_LIMIT),
});

export type OnlineSpaceHostsResult = z.infer<
  typeof onlineSpaceHostsResultSchema
>;

export const onlineSpaceHosts = defineQuery({
  name: 'onlineSpaceHosts',
  params: z.object({
    spaceIds: z.array(z.string().min(1)).max(ONLINE_SPACE_HOSTS_LIMIT),
  }),
  sampleParams: {
    spaceIds: ['00000000-0000-4000-8000-000000000001'],
  },
  staleAfterMs: ONLINE_SPACE_HOSTS_REFRESH_MS,
  entryChannel: false,
  result: onlineSpaceHostsResultSchema,
});
