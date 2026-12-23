import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import type { TurnGameCapabilities } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  BOT_DIFFICULTIES,
  GAME_CAPABILITIES,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { RegisteredSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';

const CAPABILITY_NAMES: readonly string[] = GAME_CAPABILITIES;

function assertKeys(id: string, capabilities: object): void {
  for (const [key, value] of Object.entries(capabilities)) {
    if (!CAPABILITY_NAMES.includes(key))
      throw new Error(
        `${id}: "${key}" is not a capability the platform offers (${GAME_CAPABILITIES.join(', ')})`
      );
    if (value === undefined || value === null)
      throw new Error(
        `${id}: capabilities.${key} is a placeholder — leave out a capability the game does not offer`
      );
  }
}

function assertFunctions(
  id: string,
  capability: string,
  functions: Readonly<Record<string, unknown>>
): void {
  for (const [name, value] of Object.entries(functions))
    if (typeof value !== 'function')
      throw new Error(
        `${id}: offering ${capability} needs capabilities.${capability}.${name} — supply its implementation`
      );
}

function readMember(obj: unknown, key: string): unknown {
  if (typeof obj !== 'object' || obj === null || !(key in obj))
    return undefined;
  const value: unknown = Reflect.get(obj, key);
  return value;
}

function isExplicitFalse(value: unknown): boolean {
  return value === false;
}

function assertBots(
  id: string,
  capabilities: TurnGameCapabilities,
  simulation?: RegisteredSimulation
): void {
  const human = capabilities['vs-human'];
  if (isExplicitFalse(human?.localPlayers))
    throw new Error(`${id}: localPlayers must be true when offered`);
  const bot = capabilities['vs-bot'];
  if (bot === undefined) return;
  const bots = readMember(bot, 'bots');
  if (simulation === undefined)
    assertFunctions(id, 'vs-bot', {
      'bots.choose': readMember(bots, 'choose'),
    });
  else if (simulation.bots === undefined)
    throw new Error(`${id}: game sessions need simulation bot inputs`);
  const difficultyNames: readonly string[] = BOT_DIFFICULTIES;
  const difficulties = readMember(bots, 'difficulties');
  if (
    !Array.isArray(difficulties) ||
    difficulties.some(
      (difficulty: unknown) =>
        typeof difficulty !== 'string' || !difficultyNames.includes(difficulty)
    )
  )
    throw new Error(
      `${id}: capabilities.vs-bot.bots.difficulties must be an array of ${BOT_DIFFICULTIES.join(', ')} (empty for a single bot)`
    );
  if (new Set(difficulties).size !== difficulties.length)
    throw new Error(`${id}: a bot difficulty is offered twice`);
}

export function assertTurnGameCapabilities(
  id: string,
  capabilities: TurnGameCapabilities,
  simulation?: RegisteredSimulation
): void {
  assertKeys(id, capabilities);
  assertBots(id, capabilities, simulation);
  if (capabilities.history !== undefined)
    assertFunctions(id, 'history', { record: capabilities.history.record });
  const matched = capabilities.matchmaking;
  if (matched !== undefined) {
    const notice = readMember(matched, 'notice');
    if (matched.clockChoices === true)
      assertFunctions(id, 'matchmaking', {
        'notice.timeoutDraw': readMember(notice, 'timeoutDraw'),
      });
    assertFunctions(id, 'matchmaking', {
      'notice.side': readMember(notice, 'side'),
      'notice.ending': readMember(notice, 'ending'),
    });
    if (isExplicitFalse(matched.clockChoices))
      throw new Error(
        `${id}: matchmaking.clockChoices is true when turn clocks are offered, otherwise leave it out`
      );
    if (typeof matched.namespace !== 'string')
      throw new Error(
        `${id}: offering matchmaking needs capabilities.matchmaking.namespace ("${id}/")`
      );
  }
  const puzzles = capabilities.puzzles;
  if (puzzles === undefined) return;
  puzzleLineLayout(puzzles);
  assertFunctions(id, 'puzzles', {
    'content.validate': readMember(readMember(puzzles, 'content'), 'validate'),
    marks: puzzles.marks,
    isCell: puzzles.isCell,
  });
  if (typeof puzzles.namespace !== 'string')
    throw new Error(
      `${id}: offering puzzles needs capabilities.puzzles.namespace ("${id}/")`
    );
}
