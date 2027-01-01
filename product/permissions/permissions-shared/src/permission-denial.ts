import { DENIAL_REASONS } from '@platform/policy-shared/policy';
import * as z from 'zod';

const publicDenial = z.strictObject({
  allowed: z.literal(false),
  reason: z.enum(DENIAL_REASONS),
  policyVersion: z.string().min(1),
  unlockRef: z.string().min(1).optional(),
  remaining: z.int().nonnegative().optional(),
  limit: z.int().nonnegative().optional(),
  resetsAtMs: z.int().nonnegative().optional(),
});

export function permissionDenial(code: string, value: unknown) {
  const parsed = publicDenial.safeParse(value);
  if (!parsed.success || parsed.data.reason !== code) return undefined;
  return parsed.data;
}
