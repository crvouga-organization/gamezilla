import { join } from 'node:path';
import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const authority =
  'product/play/game-session-shared/src/simulation-authority.ts';
const test = 'tests/concurrent-live-rooms.test.ts';
const restart = /\(fail\) authority restart preserves committed gameplay/;
const load = /\(fail\) concurrent live games isolate seats/;
const mutants: readonly Mutant[] = [
  {
    id: 'accept-previous-epoch-controls',
    file: authority,
    test,
    evidence: restart,
    find: 'input.epoch !== this.epoch',
    replace: 'false',
  },
  {
    id: 'accept-spectator-controls',
    file: authority,
    test,
    evidence: load,
    find: 'this.controllers.get(input.playerId) !== identity',
    replace: 'false',
  },
  {
    id: 'reuse-epoch-on-authority-restart',
    file: 'product/play/game-session-shared/src/simulation-session-launch.ts',
    test,
    evidence: restart,
    find: '(view.execution?.generation ?? 0) + 1',
    replace: '1',
  },
  {
    id: 'double-requested-snapshots',
    file: authority,
    test,
    evidence: /\(fail\) snapshot retries reach only their requester/,
    find: 'this.publishSnapshot(this.simulation.snapshot(), audience);',
    replace:
      'for (let repeat = 0; repeat < 2; repeat++) this.publishSnapshot(this.simulation.snapshot(), audience);',
  },
  {
    id: 'double-snapshot-fanout',
    file: 'product/play/game-session-shared/src/simulation-session-runtime.ts',
    test,
    evidence: load,
    find: 'this.ports.broadcast(frame.message, frame.audience);',
    replace:
      'for (let repeat = 0; repeat < 2; repeat++) this.ports.broadcast(frame.message, frame.audience);',
  },
];

export const sessionCampaign = {
  entry: import.meta,
  flags: [
    '--tsconfig-override',
    join(import.meta.dirname, '../../../../tsconfig.json'),
    '--conditions=browser',
    '--conditions=development',
    '--preload',
    '@platform/bun-test-solid-client/preload',
  ],
  mutants,
};
runMutations(sessionCampaign);

export const poolId = 'game-session-harness-ts';
