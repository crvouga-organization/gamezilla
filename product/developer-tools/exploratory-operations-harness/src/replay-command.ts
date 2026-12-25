import { parseArgs } from 'node:util';
import { playAtRevision } from '@libs/scenario-player-harness-ts/play-at-revision';
import { playReplays } from '@libs/scenario-player-harness-ts/play-replays';
import { exitCodeOf } from '@libs/scenario-player-harness-ts/replay-request';
import { withScratchFolder } from '@libs/scenario-player-harness-ts/scratch-folder';
import { fidelityNamed } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import type { Command } from './command';
import { required } from './command';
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
  const { replay, discovery } = record;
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
      return playAtRevision(discovery.sha, { key, replay, fidelity }, folder);
    const [played] = await playReplays([{ key, replay, fidelity }], folder);
    if (played === undefined) throw new Error('the replay gave no result');
    surroundings.print(played.text);
    return exitCodeOf(played);
  });
};
