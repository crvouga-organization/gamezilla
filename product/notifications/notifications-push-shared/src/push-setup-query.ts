import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';

const PushSetup = z.object({
  serverKey: z.string().nullable(),
  endpoint: z.string().nullable(),
  turnedOn: z.boolean(),
  otherDevices: z.literal(true).optional(),
  quietZone: z.string().optional(),
});

export type PushSetupValue = z.infer<typeof PushSetup>;

export const pushSetup = defineQuery({
  name: 'pushSetup',
  result: PushSetup,
  sources: ['notifications_push_devices'],
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
});
