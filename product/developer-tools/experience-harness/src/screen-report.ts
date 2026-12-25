import * as z from 'zod';

const digest = z.string().regex(/^[a-f0-9]{64}$/i);
const generatedAt = z.iso.datetime({ offset: true });
const finding = z.object({
  category: z.string(),
  rule: z.string(),
  target: z.string(),
  detail: z.string(),
});
const row = z.object({
  key: z.string(),
  storyId: z.string(),
  title: z.string(),
  storyName: z.string(),
  width: z.number(),
  height: z.number(),
  globals: z.record(z.string(), z.string()),
  status: z.enum([
    'pass',
    'fail',
    'unverified',
    'infrastructure',
    'not-applicable',
  ]),
  reason: z.string(),
  findings: z.array(finding),
  metrics: z.record(z.string(), z.number()),
  image: digest.optional(),
  previousImage: digest.optional(),
});

export const screenReport = z.object({
  schema: z.literal(1),
  revision: z.string(),
  generatedAt,
  policy: z.string(),
  coverage: z
    .object({
      seed: z.number().int().nonnegative(),
      combinations: z.number().int().positive(),
      selected: z.number().int().positive(),
      stories: z.number().int().positive(),
      bundle: digest,
      gaps: z.array(z.string()),
    })
    .optional(),
  exclusions: z.array(z.string()),
  games: z.array(z.string()),
  routes: z.array(z.string()),
  rows: z.array(row),
  history: z.array(
    z.object({
      revision: z.string(),
      generatedAt,
      passed: z.number(),
      failed: z.number(),
      unverified: z.number(),
    })
  ),
});

export type ScreenReport = z.infer<typeof screenReport>;
