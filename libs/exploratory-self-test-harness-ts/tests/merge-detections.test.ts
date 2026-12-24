import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { writeJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import { withScratchFolder } from '@libs/scenario-player-harness-ts/scratch-folder';
import type {
  DetectionOutcome,
  DetectionReport,
  MutantResult,
  PlantedDefect,
} from '../src/detection-report';
import {
  detectionReport,
  isWholeAndSound,
  unfinished,
} from '../src/detection-report';
import { detectionSummary } from '../src/detection-summary';
import { detectionsIn, mergeDetections } from '../src/merge-detections';

function planted(name: string): PlantedDefect {
  return {
    id: `purse/${name}`,
    kind: 'wrong rule',
    package: 'product/play/purse-shared',
    file: 'product/play/purse-shared/src/purse.ts',
    breaks: 'specs/purse.feature: spending takes money',
  };
}

function ended(name: string, outcome: DetectionOutcome): MutantResult {
  return { ...unfinished(planted(name), ''), outcome, scenarios: 40 };
}

function part(
  results: readonly MutantResult[],
  others: readonly string[],
  minute = 0
): DetectionReport {
  const at = (from: number): string =>
    new Date(Date.UTC(2026, 11, 22, 11, from)).toISOString();
  return detectionReport(
    {
      sha: 'a'.repeat(40),
      seed: 'detection',
      seconds: 20,
      startedAt: at(minute),
      endedAt: at(minute + 5),
    },
    results,
    { others: others.map(planted), uncovered: {}, problems: [] }
  );
}

const FIRST = part([ended('a', 'found'), ended('c', 'survived')], ['b', 'd']);
const SECOND = part(
  [ended('b', 'found'), unfinished(planted('d'), 'time ran out')],
  ['a', 'c'],
  3
);

function outcomes({ results }: DetectionReport): readonly string[] {
  return results.map(({ id, outcome }) => `${id} ${outcome}`);
}

function merge(...reports: readonly DetectionReport[]): DetectionReport {
  return mergeDetections({
    saved: reports.map((report, at) => ({
      name: `part ${String(at)}`,
      report,
    })),
    unreadable: [],
  });
}

test('the parts of one run make one result', () => {
  const report = merge(FIRST, SECOND);
  expect(outcomes(report)).toEqual([
    'purse/a found',
    'purse/b found',
    'purse/c survived',
    'purse/d unfinished',
  ]);
  expect(report).toMatchObject({
    startedAt: FIRST.startedAt,
    endedAt: SECOND.endedAt,
    others: [],
    all: { mutants: 4, outcomes: { found: 2, survived: 1, unfinished: 1 } },
  });
  expect(isWholeAndSound(report)).toBe(false);
});

test('a part that is lost leaves its planted defects unfinished, by name', () => {
  const report = merge(FIRST);
  expect(outcomes(report)).toEqual([
    'purse/a found',
    'purse/b unfinished',
    'purse/c survived',
    'purse/d unfinished',
  ]);
  const summary = detectionSummary(report);
  expect(summary).toContain('Planted defects found: 1 of 2 (50%)');
  expect(summary).toContain('`purse/b`: no result file has it');
});

test('a part that was played again counts once, and a different answer is a problem', () => {
  const again = part(
    [ended('b', 'survived'), ended('d', 'found')],
    ['a', 'c'],
    9
  );
  const report = merge(FIRST, SECOND, again);
  expect(outcomes(report)).toEqual([
    'purse/a found',
    'purse/b found',
    'purse/c survived',
    'purse/d found',
  ]);
  expect(report.problems).toEqual([
    'purse/b was found in one result and survived in another',
  ]);
  expect(isWholeAndSound(report)).toBe(false);
  const rest = part([ended('b', 'found'), ended('d', 'stalled')], ['a', 'c']);
  expect(isWholeAndSound(merge(FIRST, FIRST, rest))).toBe(true);
});

test('results of different runs are never merged', () => {
  const stranger = { ...SECOND, sha: 'b'.repeat(40) };
  expect(() => merge(FIRST, stranger)).toThrow('are not parts of one run');
  expect(() => merge(FIRST, { ...SECOND, seconds: 5 })).toThrow();
  expect(() => merge(FIRST, part([ended('b', 'found')], ['a']))).toThrow();
  expect(() => merge()).toThrow('there is no result to merge');
});

test('the result files of all runners are read wherever they were put', async () => {
  await withScratchFolder(async (folder) => {
    writeJsonFile(join(folder, 'shard-1/detection.json'), FIRST);
    writeJsonFile(join(folder, 'shard-2/detection.json'), SECOND);
    writeJsonFile(join(folder, 'shard-2/findings.json'), { schema: 'other' });
    writeJsonFile(join(folder, 'shard-3/detection.json'), {
      schema: FIRST.schema,
    });
    await Bun.write(join(folder, 'shard-4/detection.json'), '{"schema":');
    const { saved, unreadable } = detectionsIn(folder);
    expect(saved).toEqual([
      { name: 'shard-1/detection.json', report: FIRST },
      { name: 'shard-2/detection.json', report: SECOND },
    ]);
    expect(unreadable).toHaveLength(2);
    expect(unreadable[0]).toStartWith('shard-3/detection.json cannot be read');
    expect(mergeDetections({ saved, unreadable }).problems).toEqual([
      ...unreadable,
    ]);
  });
});
