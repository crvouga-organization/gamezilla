import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const matches = 'product/play/game-matchmaking-shared/src';
const finished = 'tests/finished-match-room.test.ts';

const mutants: readonly Mutant[] = [
  {
    id: 'a-late-command-begins-the-room-of-a-finished-match',
    file: `${matches}/live-match-command.ts`,
    find: 'if (await seedMatchRoom(rooms, game, false)) return true;',
    replace: 'if (await seedMatchRoom(rooms, game, true)) return true;',
    test: finished,
    evidence: /\(fail\) a command that still took the match for unfinished/,
  },
  {
    id: 'nobody-looks-again-after-starting-a-room',
    file: `${matches}/live-match-command.ts`,
    find: 'return isSeeded && !(await emptyMatchRoomIfOver({ rooms, games }, game.id));',
    replace: 'return isSeeded;',
    test: finished,
    evidence: /\(fail\) a command whose match ends while it starts the room/,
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
    id: 'players-who-came-early-are-forgotten',
    file: 'platform/room/room-server/src/room-server.ts',
    find: 'this.presence.noteIfOwed();',
    replace: '',
    test: finished,
    evidence: /\(fail\) a player who is there before the match is known/,
  },
];

export const campaign = { entry: import.meta, mutants };
runMutations(campaign);

export const poolId = 'game-session-shared-ts';
