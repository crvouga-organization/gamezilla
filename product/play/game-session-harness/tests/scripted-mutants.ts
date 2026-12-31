import { join } from 'node:path';
import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const authority =
  'product/play/game-session-shared/src/simulation-authority.ts';
const test = 'tests/concurrent-live-rooms.test.ts';
const restart = /\(fail\) authority restart preserves committed gameplay/;
const load = /\(fail\) concurrent live games isolate seats/;
const matches = 'product/play/game-matchmaking-shared/src';
const finished = '../game-session-shared/tests/finished-match-room.test.ts';
const restarted = '../game-session-shared/tests/restarted-match-room.test.ts';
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
  {
    id: 'a-late-command-begins-the-room-of-a-finished-match',
    file: `${matches}/live-match-command.ts`,
    find: "if (saved?.outcome !== 'ongoing') return false;",
    replace: 'if (saved === null) return false;',
    test: finished,
    evidence: /\(fail\) a command that still took the match for unfinished/,
  },
  {
    id: 'nobody-looks-again-after-starting-a-room',
    file: `${matches}/live-match-command.ts`,
    find: 'return isSeeded && !(await emptyMatchRoomIfOver(at, gameId));',
    replace: 'return isSeeded;',
    test: finished,
    evidence: /\(fail\) a command whose match ends while it starts the room/,
  },
  {
    id: 'a-room-brought-up-to-date-repeats-its-refusal',
    file: `${matches}/live-match-command.ts`,
    find: '`${requestId}:caught-up`',
    replace: 'requestId',
    test: restarted,
    evidence: /\(fail\) a player who resigns in a room that restarted behind/,
  },
  {
    id: 'an-emptied-room-refuses-the-command',
    file: `${matches}/live-match-command.ts`,
    find: 'if (code === MATCH_NOT_IN_ROOM) return null;',
    replace: '',
    test: finished,
    evidence: /\(fail\) a command that finds the room emptied between/,
  },
  {
    id: 'a-room-goes-on-after-the-end-of-its-match',
    file: `${matches}/live-match-command.ts`,
    find: '  await emptyMatchRoom(rooms, game);\n  return null;',
    replace: '  return null;',
    test: finished,
    evidence: /\(fail\) a command on a match that is over empties a room/,
  },
  {
    id: 'another-end-is-taken-for-the-saved-one',
    file: `${matches}/live-match-command.ts`,
    find: 'current.outcome === game.outcome && current.reason === game.reason',
    replace: "current.outcome !== 'ongoing'",
    test: finished,
    evidence:
      /\(fail\) a command on a match that is over empties a room that shows another end/,
  },
  {
    id: 'early-visitor-departure-recorded-away',
    file: 'platform/room/room-server/src/room-server-presence.ts',
    find: 'if (this.isOwed) {\n      this.pendingDeparted.clear();\n      return;\n    }',
    replace: 'if (this.isOwed) {\n      return;\n    }',
    test: finished,
    evidence:
      /\(fail\) a visitor who leaves before the match arrives is not recorded away/,
  },
];

export const campaign = {
  poolId: 'game-session-harness-ts',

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
} satisfies ScriptedCampaign;
runMutations(campaign);
