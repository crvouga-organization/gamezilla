import * as z from 'zod';
import type { ExplorationRun, Sighting } from './filing-plan';
import type { ComparedFinding } from './finding-record';
import { COMPARED_FINDING } from './finding-record';
import type { PublishedFinding } from './published-finding';
import {
  COMMIT,
  FINGERPRINT,
  INSTANT,
  parsePublishedFinding,
} from './published-finding';

export const FINDINGS_SCHEMA = 'exploratory-findings';
export const FINDINGS_VERSION = 1;

const SIGHTING = z.object({
  occurrences: z.int().min(0),
  runs: z.int().min(0),
  lastSeen: INSTANT,
  lastSha: COMMIT,
});

const FINDINGS_FILE = z.object({
  schema: z.literal(FINDINGS_SCHEMA),
  version: z.literal(FINDINGS_VERSION),
  run: z.object({
    sha: COMMIT,
    startedAt: INSTANT,
    url: z.url().max(500).nullable(),
  }),
  sightings: z.record(FINGERPRINT, SIGHTING),
  findings: z.array(z.unknown()).max(500),
  comparisons: z.array(COMPARED_FINDING).max(100),
});

export type FindingsFile = {
  readonly run: ExplorationRun;
  readonly sightings: Readonly<Record<string, Sighting>>;
  readonly findings: readonly PublishedFinding[];
  readonly comparisons: readonly ComparedFinding[];
  readonly rejected: readonly string[];
};

export function readFindingsFile(value: unknown): FindingsFile {
  const file = FINDINGS_FILE.parse(value);
  const findings: PublishedFinding[] = [];
  const rejected: string[] = [];
  for (const [index, entry] of file.findings.entries()) {
    try {
      findings.push(parsePublishedFinding(entry));
    } catch (error) {
      rejected.push(
        `finding ${String(index)}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  const { run, sightings, comparisons } = file;
  return { run, sightings, comparisons, findings, rejected };
}
