import * as z from 'zod';
import {
  digest,
  dottedId,
  instant,
  label,
  rating,
  sentence,
  sentences,
  slug,
  visualHash,
} from './knowledge-primitives';
import type { Candidates, Changes, Policy, Run } from './operations-model';

const FEATURE_LEVELS = [
  'capability',
  'screen',
  'interaction',
  'quality',
] as const;

const featureSchema = z.strictObject({
  id: slug,
  family: slug,
  name: label,
  level: z.enum(FEATURE_LEVELS),
  definition: sentence,
  games: z.union([z.literal('all'), z.array(slug).min(1)]),
  volatility: z.enum(['low', 'medium', 'high']),
  weight: rating,
});

export const taxonomySchema = z.strictObject({
  families: z
    .array(z.strictObject({ id: slug, name: label, question: sentence }))
    .min(1),
  journeys: z
    .array(z.strictObject({ id: slug, name: label, objective: sentence }))
    .min(1),
  screens: z.array(z.strictObject({ id: slug, name: label })).min(1),
  games: z
    .array(
      z.strictObject({
        id: slug,
        name: label,
        catalogIds: z.array(slug).min(1),
        searches: z.array(label).min(1),
      })
    )
    .min(1),
  features: z.array(featureSchema).min(1),
});

const imageSchema = z.strictObject({
  path: z
    .string()
    .regex(
      /^docs\/competitive-intelligence\/images\/[a-z0-9-]+\.(?:webp|mp4)$/
    ),
  sha256: digest,
  dhash: visualHash.nullable(),
});

const evidenceSchema = z.strictObject({
  id: dottedId,
  title: label,
  description: sentence,
  url: z.string().max(400),
  capturedAt: instant,
  platform: z.enum([
    'web-desktop',
    'web-tablet',
    'web-mobile',
    'ios',
    'android',
    'desktop',
    'document',
  ]),
  viewport: z
    .strictObject({ width: z.number().int(), height: z.number().int() })
    .nullable(),
  auth: z.enum(['anonymous', 'account', 'not-recorded']),
  role: slug,
  screen: slug.nullable(),
  game: slug.nullable(),
  method: z.enum([
    'browser-automation',
    'owner-capture',
    'public-document',
    'source-code',
  ]),
  manifestStep: dottedId.nullable(),
  landmarks: z.array(z.string().max(120)).max(60),
  image: imageSchema.nullable(),
  limitations: sentences,
});

const historySchema = z.strictObject({
  at: instant,
  availability: z.string(),
  statement: sentence,
  reason: sentence,
});

const AVAILABILITY = [
  'available',
  'partial',
  'paid',
  'account-required',
  'not-offered',
  'not-observed',
] as const;

const VERIFICATION = [
  'verified',
  'documented',
  'reported',
  'conflicting',
  'inaccessible',
] as const;

const observationSchema = z.strictObject({
  id: dottedId,
  feature: slug,
  game: slug.nullable(),
  kind: z.enum(['fact', 'claim', 'interpretation', 'assumption']),
  availability: z.enum(AVAILABILITY),
  statement: sentence,
  quality: z.strictObject({ rating, reason: sentence }).nullable(),
  verification: z.enum(VERIFICATION),
  evidence: z.array(dottedId).max(20),
  observedAt: instant,
  limitations: sentences,
  history: z.array(historySchema).max(20),
});

const flowSchema = z.strictObject({
  id: dottedId,
  journey: slug,
  title: label,
  objective: sentence,
  game: slug.nullable(),
  features: z.array(slug).max(20),
  preconditions: sentences,
  entryPoints: sentences,
  steps: z
    .array(
      z.strictObject({
        actor: slug,
        action: z.string().trim().min(3).max(400),
        result: z.string().trim().min(3).max(500),
        evidence: z.array(dottedId).max(8),
      })
    )
    .min(1)
    .max(30),
  branches: sentences,
  completion: sentence,
  recovery: sentences,
  strengths: sentences,
  friction: sentences,
  verification: z.enum(VERIFICATION),
  evidence: z.array(dottedId).max(30),
  observedAt: instant,
  limitations: sentences,
});

const gapSchema = z.strictObject({
  id: dottedId,
  subject: sentence,
  reason: z.enum([
    'account-required',
    'payment-required',
    'native-app-only',
    'automation-refused',
    'robots-disallowed',
    'site-unavailable',
    'opponent-required',
    'not-yet-explored',
  ]),
  detail: sentence,
  features: z.array(slug).max(120),
  recordedAt: instant,
});

export const competitorSchema = z.strictObject({
  id: slug,
  name: label,
  url: z.url(),
  summary: sentence,
  category: z.enum([
    'game-platform',
    'single-game',
    'puzzle-library',
    'casual-portal',
    'social-play',
    'daily-games',
    'native-app',
  ]),
  games: z.array(slug),
  platforms: z.array(
    z.enum(['web', 'ios', 'android', 'windows', 'macos', 'linux'])
  ),
  priority: z.strictObject({
    relevance: rating,
    quality: rating,
    popularity: rating,
    innovation: rating,
    reason: sentence,
  }),
  audience: z.strictObject({
    storeRatings: z.number().int().min(0).nullable(),
    androidDownloads: z.number().int().min(0).nullable(),
    siteRank: z.number().int().positive().nullable(),
    exception: sentence.nullable(),
    measuredAt: instant,
  }),
  access: z.strictObject({
    automation: z.enum(['allowed', 'manual-only']),
    note: sentence,
  }),
  strengths: sentences,
  weaknesses: sentences,
  evidence: z.array(evidenceSchema),
  observations: z.array(observationSchema),
  flows: z.array(flowSchema),
  gaps: z.array(gapSchema),
});

export const oursSchema = z.strictObject({
  auditedAt: instant,
  revision: z.string().regex(/^[0-9a-f]{40}$/),
  capabilities: z.array(
    z.strictObject({
      feature: slug,
      game: slug.nullable(),
      status: z.enum(['present', 'partial', 'absent', 'not-audited']),
      statement: sentence,
      quality: z.strictObject({ rating, reason: sentence }).nullable(),
      proof: z
        .array(
          z.strictObject({
            kind: z.enum(['source', 'test', 'spec', 'story', 'observed']),
            path: z.string().max(240),
          })
        )
        .max(12),
      limitations: sentences,
    })
  ),
  evidence: z.array(evidenceSchema),
  flows: z.array(flowSchema),
});

export const opportunitiesSchema = z.strictObject({
  opportunities: z.array(
    z.strictObject({
      id: slug,
      title: label,
      kind: z.enum(['close-gap', 'improve', 'exceed-market', 'protect-lead']),
      problem: sentence,
      principle: sentence,
      recommendation: sentence,
      avoid: sentence,
      features: z.array(slug).min(1),
      games: z.union([z.literal('all'), z.array(slug).min(1)]),
      evidence: z.array(z.string()).min(1),
      impact: rating,
      confidence: rating,
      effort: rating,
      status: z.enum(['proposed', 'accepted', 'shipped', 'declined']),
      assumptions: sentences,
    })
  ),
});

const decisionSchema = z.strictObject({
  feature: slug,
  game: slug.nullable(),
  choice: z.enum(['fix', 'fixed', 'leave']),
  reason: sentence,
  revisit: sentence.nullable(),
  pullRequests: z.array(z.number().int().positive()).max(12),
  decidedAt: instant,
});

export const decisionsSchema = z.strictObject({
  decisions: z.array(decisionSchema),
});

export const procedureSchema = z.strictObject({
  purpose: sentence,
  rules: z.array(sentence).min(1),
  steps: z.array(sentence).min(1),
  ratings: z.array(z.strictObject({ rating, meaning: sentence })).length(5),
  kinds: z.record(z.string(), sentence),
  verification: z.record(z.enum(VERIFICATION), sentence),
  availability: z.record(z.enum(AVAILABILITY), sentence),
});

export type Taxonomy = z.infer<typeof taxonomySchema>;
export type Feature = z.infer<typeof featureSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Observation = z.infer<typeof observationSchema>;
export type Flow = z.infer<typeof flowSchema>;
export type Competitor = z.infer<typeof competitorSchema>;
export type Ours = z.infer<typeof oursSchema>;
export type Opportunities = z.infer<typeof opportunitiesSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type Decisions = z.infer<typeof decisionsSchema>;
export type Procedure = z.infer<typeof procedureSchema>;

export type Knowledge = {
  readonly taxonomy: Taxonomy;
  readonly policy: Policy;
  readonly procedure: Procedure;
  readonly competitors: readonly Competitor[];
  readonly ours: Ours;
  readonly opportunities: Opportunities;
  readonly decisions: Decisions;
  readonly candidates: Candidates;
  readonly changes: Changes;
  readonly runs: readonly Run[];
};
