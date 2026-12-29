import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ACCESS_SOURCES } from '@product/permissions-shared/access-facts';
import { MEMBERSHIP_THEMES } from '@product/permissions-shared/membership-themes';
import * as z from 'zod';
import { roomTopic } from './space-room-topic';

const ACCESS_RECHECK_MS = 30_000;

export const spaceTheme = defineQuery({
  name: 'spaceTheme',
  params: z.object({ spaceId: z.string().min(1) }),
  sampleParams: { spaceId: 'friday-games' },
  result: z.object({ theme: z.enum(MEMBERSHIP_THEMES) }),
  sources: ['spaces', 'spaces_users', ...ACCESS_SOURCES],
  entryChannel: ({ spaceId }) => [roomTopic(spaceId), 'system:client_config'],
  staleAfterMs: ACCESS_RECHECK_MS,
});
