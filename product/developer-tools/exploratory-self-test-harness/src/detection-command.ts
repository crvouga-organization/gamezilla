// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  FINDINGS_SCHEMA,
  FINDINGS_VERSION,
} from '@platform/exploratory-findings-server/findings-file';
import {
  knownTargets,
  selected,
} from '@product/exploratory-testing-harness/catalog-targets';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import { currentCommit } from '@product/scenario-player-harness/checkout';
import * as z from 'zod';
import type { DetectionReport } from './detection-report';
import { isWholeAndSound, plantedDefect } from './detection-report';
import { detectionSummary } from './detection-summary';
import type {
  DetectionSurroundings,
  MeasuredDetection,
} from './measure-detection';
import { MAX_LANES, measureDetection } from './measure-detection';
import { detectionsIn, mergeDetections } from './merge-detections';
import { placeMutants, shareOf } from './mutant-places';
import { mutantPool } from './mutant-pool';

export type DetectionCommandSurroundings = Omit<
  DetectionSurroundings,
  'save'
> & {
  readonly workflow: { readonly url: string | null };
  readonly summarize: (markdown: string) => void;
};

const SEED = 'detection';
const NOTHING_TO_MEASURE = 2;

const REQUEST = z.object({
  mutant: z.array(z.string()),
  target: z.array(z.string()),
  lanes: z.coerce.number().int().min(1).max(MAX_LANES),
  seconds: z.coerce.number().int().min(1).max(600),
  shard: z
    .string()
    .regex(/^\d+\/\d+$/, 'a shard is written like 2/8')
    .transform((text) => text.split('/').map(Number))
    .pipe(z.tuple([z.int().min(1), z.int().max(64)]))
    .refine(([index, of]) => index <= of, 'a shard is written like 2/8'),
  merge: z.string(),
  out: z.string(),
  findings: z.string(),
});
type DetectionCommandRequest = z.infer<typeof REQUEST>;

function requested(args: string[]): DetectionCommandRequest {
  const { values } = parseArgs({
    args,
    options: {
      mutant: { type: 'string', multiple: true, default: [] },
      target: { type: 'string', multiple: true, default: [] },
      lanes: { type: 'string', default: '2' },
      seconds: { type: 'string', default: '20' },
      shard: { type: 'string', default: '1/1' },
      merge: { type: 'string', default: '' },
      out: { type: 'string', default: '' },
      findings: { type: 'string', default: '' },
    },
  });
  return REQUEST.parse(values);
}

function syntheticFindings(
  { report, findings }: MeasuredDetection,
  url: string | null
): unknown {
  const { sha, startedAt } = report;
  const sightings = [...Map.groupBy(findings, (one) => one.fingerprint)].map(
    ([fingerprint, { length }]) => [
      fingerprint,
      { occurrences: length, runs: 1, lastSeen: startedAt, lastSha: sha },
    ]
  );
  return {
    schema: FINDINGS_SCHEMA,
    version: FINDINGS_VERSION,
    run: { sha, startedAt, url },
    sightings: Object.fromEntries(sightings),
    findings: findings.map(({ artifact }) => artifact),
    comparisons: [],
  };
}

function exitCode(report: DetectionReport): number {
  return isWholeAndSound(report) ? 0 : 1;
}

function merged(
  { merge, out }: DetectionCommandRequest,
  { summarize }: DetectionCommandSurroundings
): number {
  const report = mergeDetections(detectionsIn(merge));
  summarize(detectionSummary(report));
  if (out !== '') writeJsonFile(out, report);
  return exitCode(report);
}

async function measured(
  request: DetectionCommandRequest,
  surroundings: DetectionCommandSurroundings
): Promise<number> {
  const { mutants, problems } = await mutantPool();
  const { placed, uncovered } = placeMutants(
    mutants.filter(({ id }) => selected(id, request.mutant)),
    knownTargets(),
    request.target
  );
  if (placed.length === 0) {
    surroundings.print(
      'no planted defect matches: there is nothing to measure'
    );
    return NOTHING_TO_MEASURE;
  }
  const { own, others } = shareOf(placed, request.shard);
  const { lanes, seconds, findings } = request;
  const folder = mkdtempSync(join(tmpdir(), 'defect-detection-'));
  const out = request.out === '' ? join(folder, 'detection.json') : request.out;
  const detection = await measureDetection(
    {
      placed: own,
      lanes,
      folder,
      sha: currentCommit(),
      effort: { seed: SEED, seconds },
    },
    { others: others.map(plantedDefect), uncovered, problems },
    { ...surroundings, save: (report) => writeJsonFile(out, report) }
  );
  surroundings.summarize(detectionSummary(detection.report));
  if (findings !== '')
    writeJsonFile(
      findings,
      syntheticFindings(detection, surroundings.workflow.url)
    );
  surroundings.print(`the whole result is in ${out}; logs are in ${folder}`);
  return exitCode(detection.report);
}

export async function detectionCommand(
  args: string[],
  surroundings: DetectionCommandSurroundings
): Promise<number> {
  const request = requested(args);
  return request.merge === ''
    ? await measured(request, surroundings)
    : merged(request, surroundings);
}
