import type { ScenarioResult } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import { parseScenario } from '@platform/deterministic-scenario-shared/scenario';
import { FIDELITIES } from '@platform/deterministic-scenario-shared/taxonomy';
import { SCENARIO_GROUP } from '@product/scenario-catalog-harness/scenario-groups';
import * as z from 'zod';

const REPLAY_VERDICTS = [
  'fails-as-recorded',
  'fails-differently',
  'passes',
  'incompatible',
  'unsupported',
  'inconclusive',
] as const;
export type ReplayVerdict = (typeof REPLAY_VERDICTS)[number];

const EXIT_CODES: Readonly<Record<ReplayVerdict, number>> = {
  passes: 0,
  'fails-as-recorded': 1,
  'fails-differently': 1,
  incompatible: 2,
  unsupported: 2,
  inconclusive: 2,
};

export function exitCodeOf({
  verdict,
}: {
  readonly verdict: ReplayVerdict;
}): number {
  return EXIT_CODES[verdict];
}

const REQUESTED = z.object({
  key: z.string(),
  replay: z.unknown(),
  fidelity: z.enum(FIDELITIES).nullable(),
  invariant: z.string().nullable().optional(),
});

const FAILURE = z.object({
  phase: z.enum(['open', 'steps', 'settle', 'close']),
  step: z.int(),
  action: z.string().nullable(),
  virtualMs: z.number(),
  kind: z.enum([
    'invariant',
    'crash',
    'nondeterminism',
    'stalled',
    'generator',
  ]),
  invariant: z.string().nullable(),
  errorName: z.string(),
  message: z.string(),
  frames: z.array(z.string()),
  fingerprint: z.string(),
});

const RESULT = z.object({
  scenario: z.unknown(),
  failure: FAILURE.nullable(),
  unsupported: z.record(z.string(), z.string()).optional(),
  commands: z.object({
    applied: z.int(),
    skipped: z.int(),
    idle: z.int(),
  }),
});

const REPLAYED = z.object({
  key: z.string(),
  verdict: z.enum(REPLAY_VERDICTS),
  detail: z.string(),
  text: z.string(),
  outcome: RESULT.nullable(),
});

const REPLAY_REQUEST = z.object({
  group: SCENARIO_GROUP,
  out: z.string(),
  replays: z.array(REQUESTED),
});

export type RequestedReplay = z.infer<typeof REQUESTED>;
export type ReplayRequest = z.infer<typeof REPLAY_REQUEST>;
export type Replayed = Omit<z.infer<typeof REPLAYED>, 'outcome'> & {
  readonly outcome: ScenarioResult | null;
};

export function readReplayRequest(value: unknown): ReplayRequest {
  return REPLAY_REQUEST.parse(value);
}

export function readScenarioResult(value: unknown): ScenarioResult {
  const result = RESULT.parse(value);
  return { ...result, scenario: parseScenario(result.scenario) };
}

export function readReplayed(value: unknown): readonly Replayed[] {
  return z
    .array(REPLAYED)
    .parse(value)
    .map(({ outcome, ...replayed }) => ({
      ...replayed,
      outcome: outcome === null ? null : readScenarioResult(outcome),
    }));
}
