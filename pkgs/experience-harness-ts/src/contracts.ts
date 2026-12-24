import * as z from 'zod';

const frame = z.string().regex(/^[a-zA-Z0-9_-]+\.jpg$/);
const strings = z.array(z.string());
const actor = z.object({ id: z.string(), name: z.string(), role: z.string() });
export const scenario = z.object({
  schema: z.literal(1),
  id: z.string(),
  title: z.string(),
  description: z.string(),
  features: strings,
  routes: strings,
  actors: z.array(actor),
  states: strings,
  preconditions: strings,
  outcomes: strings,
  interactions: strings,
  device: z.enum(['desktop', 'mobile', 'tablet']),
  theme: z.enum(['light', 'dark']),
  sources: strings,
});
const version = z.object({
  commit: z.string(),
  revision: z.string(),
  date: z.string(),
  changed: strings,
});
const assertion = z.object({
  actor: z.string(),
  expected: z.string(),
  observed: z.string(),
  passed: z.boolean(),
  at: z.number(),
});
const checkpoint = z.object({
  scenario: z.string(),
  step: z.string(),
  actor: z.string(),
  at: z.number(),
  route: z.string(),
  image: frame,
  thumb: frame,
  expected: z.string(),
  observed: z.string(),
  checks: z.array(assertion),
});
const event = z.object({
  id: z.string(),
  chapter: z.string(),
  action: z.string(),
  active: strings,
  start: z.number(),
  end: z.number(),
  expected: z.string(),
  checks: z.array(assertion),
  shots: z.array(checkpoint),
  passed: z.boolean(),
});
const diagnostic = z.object({
  actor: z.string(),
  step: z.string(),
  at: z.number(),
  kind: z.enum([
    'console',
    'exception',
    'request',
    'assertion',
    'capture',
    'environment',
  ]),
  message: z.string(),
});
const recording = z.object({
  file: z.string().regex(/^[a-zA-Z0-9_-]+\.(mp4|webm)$/),
  actor: z.string(),
  offset: z.number(),
  duration: z.number(),
  drift: z.number(),
  width: z.number(),
  height: z.number(),
  sync: z.boolean(),
  inputs: z.number().int().nonnegative().optional(),
});
export const manifest = z.object({
  schema: z.literal(1),
  run: z.string(),
  scenario,
  version,
  started: z.string(),
  duration: z.number(),
  status: z.enum(['running', 'failed', 'verified']),
  timeline: z.array(event),
  diagnostics: z.array(diagnostic),
  media: z.array(recording),
  traces: z.array(z.string().regex(/^[a-zA-Z0-9_-]+\.zip$/)),
  contact: frame.optional(),
});
export const coverage = z.object({
  schema: z.literal(1),
  id: z.string(),
  title: z.string(),
  source: z.string(),
  feature: z.string(),
  status: z.enum([
    'discovered',
    'implemented',
    'recorded',
    'verified',
    'missing',
    'failed',
    'stale',
    'unsupported',
  ]),
  reason: z.string(),
  changed: strings,
  cases: strings.optional(),
  owner: z.string().optional(),
  gapKind: z
    .enum([
      'component',
      'fixture',
      'journey',
      'security',
      'service',
      'deployment',
    ])
    .optional(),
  related: strings.optional(),
  focus: z
    .object({
      scenario: z.string(),
      step: z.string(),
      scope: z.string(),
      evidence: z
        .enum(['verified', 'stale', 'failed', 'unavailable', 'pending'])
        .optional(),
    })
    .optional(),
  run: z.string().optional(),
  review: z
    .enum(['unreviewed', 'changes requested', 'human-approved'])
    .optional(),
});
export const feedback = z.object({
  schema: z.literal(1),
  run: z.string(),
  scenario: z.string(),
  version: z.string(),
  actor: z.string(),
  at: z.number(),
  step: z.string(),
  image: z.string(),
  expected: z.string(),
  observed: z.string(),
  status: z.enum(['comment', 'changes requested', 'human-approved']),
  date: z.string(),
});
export type Actor = z.infer<typeof actor>;
export type Scenario = z.infer<typeof scenario>;
export type Manifest = z.infer<typeof manifest>;
export type Recording = z.infer<typeof recording>;
export type Version = z.infer<typeof version>;
export type Step = z.infer<typeof event>;
export type Diagnostic = z.infer<typeof diagnostic>;
export type Coverage = z.infer<typeof coverage>;
export type Feedback = z.infer<typeof feedback>;
export const coverageReport = z.object({
  schema: z.literal(1),
  version,
  registry: scenario.array(),
  coverage: coverage.array(),
  problems: strings,
});
export type Library = {
  schema: 1;
  version: Version;
  runs: Manifest[];
  coverage: Coverage[];
  problems: string[];
  feedback: Feedback[];
};
export { type ScreenReport, screenReport } from './screen-report';
export type SpecFeature = {
  readonly context: string;
  readonly path: string;
  readonly key: string;
  readonly owner?: string;
};
