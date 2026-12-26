import type { TurnGameCapabilities } from '@platform/turn-game-shared/game-rules';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { assertHarnessGame } from '@product/game-session-harness/harness-game';
import { defineGame } from '@product/game-session-shared/game-definition';
import { COUNTING_RACE_FIXTURES } from '../reference-game/counting-race-fixtures';
import {
  COUNTING_RACE_CLIENT,
  COUNTING_RACE_GAME,
  COUNTING_RACE_PUZZLES,
  COUNTING_RACE_TURN_GAME,
} from '../reference-game/counting-race-game';

const CAPABILITIES = {
  puzzles: COUNTING_RACE_PUZZLES,
} satisfies TurnGameCapabilities;

const SHARED = defineGame({
  rules: COUNTING_RACE_TURN_GAME.rules,
  capabilities: CAPABILITIES,
  turnAutomation: COUNTING_RACE_TURN_GAME.turnAutomation,
});

export const PUZZLE_ONLY_GAME = assertHarnessGame({
  label: 'puzzle-only counting race',
  shared: SHARED,
  client: defineGameClient({
    shared: SHARED,
    title: COUNTING_RACE_CLIENT.title,
    caption: COUNTING_RACE_CLIENT.caption,
    subtitle: COUNTING_RACE_CLIENT.subtitle,
    presentation: COUNTING_RACE_CLIENT.presentation,
    puzzleFeed: COUNTING_RACE_CLIENT.puzzleFeed,
  }),
  fixtures: COUNTING_RACE_FIXTURES,
  ...(COUNTING_RACE_GAME.puzzleSounds === undefined
    ? {}
    : { puzzleSounds: COUNTING_RACE_GAME.puzzleSounds }),
  ...(COUNTING_RACE_GAME.slice === undefined
    ? {}
    : { slice: COUNTING_RACE_GAME.slice }),
});
