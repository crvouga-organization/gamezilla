import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import { fidelityNamed } from '@platform/deterministic-scenario-shared/taxonomy';
import { readJsonFile } from '@product/exploratory-testing-harness/json-files';
import { committedGroupOf } from '@product/scenario-catalog-harness/catalog-files';
import { playAtRevision } from '@product/scenario-player-harness/play-at-revision';
import {
  playReplays,
  startSweep,
} from '@product/scenario-player-harness/play-replays';
import { exitCodeOf } from '@product/scenario-player-harness/replay-request';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import * as z from 'zod';
import type { Command } from './command';
import { required, wholeNumber } from './command';
import { readFinding } from './tracked-findings';

export const replayCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      issue: { type: 'string' },
      fidelity: { type: 'string' },
      original: { type: 'boolean', default: false },
    },
  });
  const { record } = await readFinding(
    surroundings.github(),
    Number(required('issue', values.issue))
  );
  const { replay, discovery, invariant } = record;
  if (replay === null) {
    surroundings.print(
      'the recording was too large for the issue; its run keeps it as an artifact'
    );
    return 2;
  }
  const fidelity =
    values.fidelity === undefined ? null : fidelityNamed(values.fidelity);
  const key = `issue ${String(values.issue)}`;
  return withScratchFolder(async (folder) => {
    if (values.original)
      return playAtRevision(
        discovery.sha,
        { key, replay, fidelity, invariant },
        folder
      );
    const [played] = await playReplays(
      [{ key, replay, fidelity, invariant }],
      folder
    );
    if (played === undefined) throw new Error('the replay gave no result');
    surroundings.print(played.text);
    return exitCodeOf(played);
  });
};

const RESULTS = z.looseObject({
  complete: z.boolean(),
  candidates: z.int(),
  fired: z.int(),
  paired: z.int(),
  raced: z.int(),
  failures: z.array(z.unknown()),
});

function sweepStatus(
  report: z.infer<typeof RESULTS>,
  options: { pairs: boolean; races: boolean; 'require-fired': boolean }
): 0 | 1 | 2 {
  if (report.failures.length > 0) return 1;
  if (!report.complete || report.candidates === 0) return 2;
  if (!options['require-fired']) return 0;
  if (options.races && !report.raced) return 2;
  if (options.pairs && !report.paired) return 2;
  return report.fired === report.candidates ? 0 : 2;
}

export const sweepCommand: Command = async (
  args,
  { print, timers, stopRequested }
) => {
  const { values } = parseArgs({
    args,
    options: {
      replay: { type: 'string' },
      limit: { type: 'string', default: '500' },
      fault: { type: 'string' },
      pairs: { type: 'boolean', default: false },
      races: { type: 'boolean', default: false },
      'require-fired': { type: 'boolean', default: false },
    },
  });
  const { scenario } = readReplay(
    readJsonFile(required('replay', values.replay))
  );
  const group = committedGroupOf(scenario.target);
  if (group === null || scenario.fidelity !== 'in-process') {
    print('A sweep requires a registered in-process target.');
    return 2;
  }
  const maxReplays = wholeNumber('limit', values.limit, {
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
  });
  return withScratchFolder(async (folder) => {
    const out = join(folder, 'sweep.json');
    const player = startSweep({
      group,
      folder,
      name: 'sweep',
      request: {
        group,
        out,
        scenario,
        maxReplays,
        pairs: values.pairs,
        races: values.races,
        only: values.fault,
      },
    });
    const cancel = timers.setInterval(() => {
      if (stopRequested()) player.signal('SIGTERM');
    }, 500);
    const code = await player.exited.finally(() =>
      timers.clearInterval(cancel)
    );
    if (code !== 0) {
      print('The sweep player stopped before it could report results.');
      return 2;
    }
    const report = RESULTS.parse(readJsonFile(out));
    print(JSON.stringify(report, null, 2));
    return sweepStatus(report, values);
  });
};
