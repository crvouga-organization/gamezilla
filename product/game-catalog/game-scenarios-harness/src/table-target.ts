import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { rulesPackages } from './rules-packages';
import type { Table } from './table';
import { currentGame, openTable } from './table';
import { offersUndo, TABLE_ACTIONS } from './table-actions';
import {
  BOT_INVARIANT,
  HAND_INVARIANT,
  SECRET_INVARIANT,
  TURN_INVARIANTS,
  UNDO_INVARIANT,
} from './table-invariants';
import { seatEveryone, TABLE_INPUTS, tableInput } from './table-opening';
import { TABLE_RECOVERY } from './table-recovery';
import type { TableFault } from './table-room';

const NO_FAULT: TableFault = {};

const TABLE_FAULTS = {
  restart: {
    fault: 'process-restart',
    level: 'ordinary',
    boundary: 'room or device state',
    contract:
      'The server or one device reopens the table from its serialized state.',
  },
  retryMove: {
    fault: 'retry',
    level: 'ordinary',
    boundary: 'player to game session',
    contract:
      'A player can retry the last accepted move or secret choice at its original ply.',
  },
} as const;

function invariantsFor(
  game: TurnHarnessGame
): readonly SystemInvariant<Table>[] {
  const { rules, capabilities } = game.shared.turnGame;
  const secret = rules.setup !== undefined || rules.hands !== undefined;
  const undoable = !secret && capabilities['vs-human']?.localPlayers === true;
  return [
    ...(rules.hands === undefined ? [] : [HAND_INVARIANT]),
    ...TURN_INVARIANTS,
    TABLE_RECOVERY,
    ...(secret ? [SECRET_INVARIANT] : []),
    ...(capabilities['vs-bot'] === undefined ? [] : [BOT_INVARIANT]),
    ...(undoable ? [UNDO_INVARIANT] : []),
  ];
}

function actionsFor(game: TurnHarnessGame) {
  const { rules, capabilities } = game.shared.turnGame;
  const undoable =
    rules.setup === undefined &&
    rules.hands === undefined &&
    capabilities['vs-human']?.localPlayers === true;
  return TABLE_ACTIONS.filter(
    ({ name }) =>
      (name !== 'undo' || undoable) &&
      (name !== 'botMove' || capabilities['vs-bot'] !== undefined)
  );
}

const tableFaults = directFaults((table: Table) => ({
  restart: { choices: table.devices.size + 1, evidence: table.restarts },
  retryMove: {
    phase: 'retry',
    choices: table.latest !== null,
    evidence: table.attempts.at(-1),
  },
}));

export function tableTarget(
  game: TurnHarnessGame,
  fault: TableFault = NO_FAULT,
  suffix = ''
): SystemTarget<Table> {
  return systemTarget<Table>({
    id: `games/${game.shared.id}/table${suffix}`,
    title: `${game.label}: everyone at one table keeps to the rules of play`,
    domain: 'gameplay',
    sources: [
      'product/play/game-session-shared',
      'product/permissions/permissions-shared',
      'platform/turn-game/turn-game-shared',
      ...rulesPackages(game.shared.turnGame.rules),
    ],
    mechanisms: [
      'invariant',
      'model-based',
      'metamorphic',
      'differential',
      'fault-injection',
    ],
    simulation:
      'Commands reach the real session rules directly and in one order. The network, storage and clocks of a room are left out.',
    system: defineSystem<Table, unknown>({
      name: `table-${game.shared.id}`,
      create: (session, args) => {
        const table = openTable(session, game, fault);
        seatEveryone(table, tableInput(args));
        return table;
      },
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: actionsFor(game),
    }),
    faults: TABLE_FAULTS,
    watchFaults: tableFaults,
    invariants: invariantsFor(game),
    inputs: TABLE_INPUTS,
    observe: (table) => {
      const current = currentGame(table.state);
      return {
        status: current.status,
        turn: current.turn,
        waiting: current.awaiting.length,
        moves: current.moves.length,
        note: table.note,
        configured: table.configured,
        restarts: table.restarts,
        undo: offersUndo(table),
      };
    },
    maxSteps: 24,
  });
}
