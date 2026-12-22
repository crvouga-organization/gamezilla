// @io-wall-ok filesystem
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import * as z from 'zod';
import type { DetectionReport, MutantResult } from './detection-report';
import {
  DETECTION_SCHEMA,
  detectionReport,
  readDetectionReport,
  unfinished,
} from './detection-report';

export type SavedDetection = {
  readonly name: string;
  readonly report: DetectionReport;
};

export type SavedDetections = {
  readonly saved: readonly SavedDetection[];
  readonly unreadable: readonly string[];
};

const ANY_RESULT = z.object({ schema: z.literal(DETECTION_SCHEMA) });

export function detectionsIn(folder: string): SavedDetections {
  const saved: SavedDetection[] = [];
  const unreadable: string[] = [];
  const names = readdirSync(folder, { recursive: true, encoding: 'utf8' });
  for (const name of names.toSorted()) {
    if (!name.endsWith('.json')) continue;
    try {
      const value = readJsonFile(join(folder, name));
      if (ANY_RESULT.safeParse(value).success)
        saved.push({ name, report: readDetectionReport(value) });
    } catch (error) {
      unreadable.push(
        `${name} cannot be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return { saved, unreadable };
}

function sameRun({ sha, seed, seconds, results, others }: DetectionReport) {
  const planted = [...results, ...others].map(({ id }) => id).toSorted();
  return JSON.stringify({ sha, seed, seconds, planted });
}

type Joined = {
  readonly results: ReadonlyMap<string, MutantResult>;
  readonly doubts: readonly string[];
};

function joined(reports: readonly DetectionReport[]): Joined {
  const results = new Map<string, MutantResult>();
  const doubts: string[] = [];
  for (const result of reports.flatMap((report) => report.results)) {
    const { id, outcome } = result;
    const known = results.get(id);
    if (known === undefined || known.outcome === 'unfinished')
      results.set(id, result);
    else if (outcome !== 'unfinished' && outcome !== known.outcome)
      doubts.push(
        `${id} was ${known.outcome} in one result and ${outcome} in another`
      );
  }
  return { results, doubts };
}

export function mergeDetections({
  saved,
  unreadable,
}: SavedDetections): DetectionReport {
  const [first] = saved;
  if (first === undefined) throw new Error('there is no result to merge');
  const stranger = saved.find(
    ({ report }) => sameRun(report) !== sameRun(first.report)
  );
  if (stranger !== undefined)
    throw new Error(
      `${stranger.name} and ${first.name} are not parts of one run: the commit, the seed, the seconds or the planted defects differ`
    );
  const reports = saved.map(({ report }) => report);
  const { results, doubts } = joined(reports);
  const { sha, seed, seconds, uncovered, others } = first.report;
  const lost = others.flatMap((planted) =>
    results.has(planted.id)
      ? []
      : [unfinished(planted, 'no result file has it')]
  );
  return detectionReport(
    {
      sha,
      seed,
      seconds,
      startedAt: reports.map(({ startedAt }) => startedAt).toSorted()[0] ?? '',
      endedAt:
        reports
          .map(({ endedAt }) => endedAt)
          .toSorted()
          .at(-1) ?? '',
    },
    [...results.values(), ...lost].toSorted((left, right) =>
      left.id < right.id ? -1 : 1
    ),
    {
      others: [],
      uncovered,
      problems: [
        ...new Set(reports.flatMap(({ problems }) => problems)),
        ...doubts,
        ...unreadable,
      ],
    }
  );
}
