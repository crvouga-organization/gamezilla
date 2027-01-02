// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import { readFindingsFile } from '@product/exploratory-findings-server/findings-file';
import { readJsonFile } from '@product/exploratory-testing-harness/json-files';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import fc from 'fast-check';
import type { DetectionCommandSurroundings } from '../src/detection-command';
import { detectionCommand } from '../src/detection-command';
import type { DetectionReport } from '../src/detection-report';
import { readDetectionReport } from '../src/detection-report';
import { exploreEdited } from '../src/explore-edited';
import type { DetectionPlan } from '../src/measure-detection';
import { measureDetection } from '../src/measure-detection';
import type { SourceEdit } from '../src/mutant';
import type { PlacedMutant } from '../src/search-mutant';

const FOUND = 'connect-four-shared-ts/award-opponent-point';
const TARGET = 'games/connect-four/rules';
const RULES =
  'product/games/connect-four/connect-four-shared/src/connect-four.ts';

function surroundings() {
  const printed: string[] = [];
  const around: DetectionCommandSurroundings = {
    clock: wallClock,
    timers: wallTimers,
    stopRequested: () => false,
    print: (text) => printed.push(text),
    summarize: (text) => printed.push(text),
    workflow: { url: 'https://github.com/example/repo/actions/runs/77' },
  };
  return { around, printed };
}

const WITHOUT_EFFECT: SourceEdit = {
  id: 'without-effect',
  file: RULES,
  find: 'if (winner === 2) return [scores[0], scores[1] + 1];',
  replace: 'if (winner === 2) return [scores[0], 1 + scores[1]];',
};
const NOTHING_LEFT_OUT = { others: [], uncovered: {}, problems: [] };

function placed(edit: SourceEdit, target = TARGET): PlacedMutant {
  return {
    mutant: { ...edit, kind: 'wrong rule', breaks: 'nothing' },
    places: [{ group: 'turn-games', targets: [target] }],
  };
}

function planFor(
  folder: string,
  seconds: number,
  mutants: readonly PlacedMutant[]
): DetectionPlan {
  return {
    folder,
    lanes: 4,
    sha: 'a'.repeat(40),
    effort: { seed: 'detection', seconds },
    placed: mutants,
  };
}

function outcomes({ results }: DetectionReport) {
  return results.map(({ id, outcome }) => [id, outcome]);
}

test('a defect of a real module is found, confirmed without it and written down as synthetic', async () => {
  await withScratchFolder(async (folder) => {
    const out = join(folder, 'detection.json');
    const findings = join(folder, 'findings.json');
    const { around, printed } = surroundings();
    await detectionCommand(
      ['--mutant', FOUND, '--target', TARGET, '--out', out].concat([
        '--findings',
        findings,
      ]),
      around
    );
    const { results } = readDetectionReport(readJsonFile(out));
    expect(results).toMatchObject([
      {
        id: FOUND,
        outcome: 'found',
        target: TARGET,
        invariant: 'connect-four.moves-change-the-board-as-the-rules-say',
      },
    ]);
    expect(results[0]?.scenarios).toBeGreaterThan(0);
    expect(printed.join('\n')).toContain('1 of 1 (100%)');
    const file = readFindingsFile(readJsonFile(findings));
    expect(file.rejected).toEqual([]);
    expect(
      file.findings.map(({ report }) => report.provenance.synthetic)
    ).toEqual([true]);
    expect(Object.keys(file.sightings)).toEqual([
      results[0]?.fingerprint ?? 'none',
    ]);
  });
}, 120_000);

test('an edit without effect survives, an unused module is not reached and a broken one is refused at start', async () => {
  await withScratchFolder(async (folder) => {
    const { report, findings } = await measureDetection(
      planFor(folder, 1, [
        placed(WITHOUT_EFFECT),
        placed({
          id: 'unused-module',
          // Part of the web build, which no scenario loads whatever a game imports.
          file: 'product/app-shell/app-shell-vite-server/src/crash-maps.ts',
          find: "name: 'crash-maps-write',",
          replace: "name: '',",
        }),
        placed({
          id: 'does-not-load',
          file: RULES,
          find: "const CONNECT_FOUR_PREFIX = 'c4:1:';",
          replace: "throw new Error('planted');",
        }),
        placed({ ...WITHOUT_EFFECT, id: 'never-starts' }, 'games/none/rules'),
      ]),
      NOTHING_LEFT_OUT,
      { ...surroundings().around, save: () => undefined }
    );
    expect(findings).toEqual([]);
    expect(outcomes(report)).toEqual([
      ['without-effect', 'survived'],
      ['unused-module', 'not reached'],
      ['does-not-load', 'refused at start'],
      ['never-starts', 'stalled'],
    ]);
    expect(report.results[0]?.explored[TARGET]).toBeGreaterThanOrEqual(190);
    expect(report.results[2]?.detail).toStartWith(
      'the player ended with code 1: error: planted'
    );
  });
}, 120_000);

test('a stopped run says what it did not play to the end', async () => {
  await withScratchFolder(async (folder) => {
    const saved: DetectionReport[] = [];
    const { around } = surroundings();
    const stopAt = wallClock.now() + 2_500;
    const { report } = await measureDetection(
      {
        ...planFor(folder, 60, [
          placed(WITHOUT_EFFECT),
          placed({ ...WITHOUT_EFFECT, id: 'waits-for-its-turn' }),
        ]),
        lanes: 1,
      },
      NOTHING_LEFT_OUT,
      {
        ...around,
        stopRequested: () => wallClock.now() > stopAt,
        save: (soFar) => saved.push(soFar),
      }
    );
    const nothingYet = [
      ['without-effect', 'unfinished'],
      ['waits-for-its-turn', 'unfinished'],
    ];
    expect(outcomes(report)).toEqual(nothingYet);
    expect(saved.map(outcomes)).toEqual([nothingYet, nothingYet]);
  });
}, 60_000);

test('an exploration that runs out of time does not count as finished', async () => {
  const target = propertyTarget<number>({
    id: 'services/numbers',
    title: 'Numbers',
    domain: 'gameplay',
    sources: [],
    mechanisms: ['property-based'],
    input: fc.nat(),
    isInput: (value) => typeof value === 'number',
    invariants: [],
  });
  const explored = async (scenarioMs: number) => {
    const { clock, timers } = createHarnessClock();
    const { finished, scenarios } = await exploreEdited(
      {
        targets: [target],
        budget: { seed: 'detection', seconds: 1, scenarios: 100 },
        known: [],
        loaded: () => true,
        sha: 'a'.repeat(40),
        at: new Date(0).toISOString(),
        source: 'nothing',
        runtime: 'bun',
      },
      { clock, timers, playing: () => clock.advance(scenarioMs) }
    );
    return { finished, scenarios };
  };
  expect(await explored(1)).toEqual({ finished: true, scenarios: 100 });
  const late = await explored(50);
  expect(late.finished).toBe(false);
  expect(late.scenarios).toBeLessThan(100);
});

test('a name that no planted defect has is not a measurement', async () => {
  const { around, printed } = surroundings();
  expect(await detectionCommand(['--mutant', 'nobody/nothing'], around)).toBe(
    2
  );
  expect(printed).toEqual([
    'no planted defect matches: there is nothing to measure',
  ]);
});
