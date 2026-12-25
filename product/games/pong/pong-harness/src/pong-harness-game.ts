import {
  assertHarnessGame,
  type SimulationHarnessGame,
} from '@product/game-session-harness/harness-game';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import { pongGameShared } from '@product/pong-shared/pong-game';
import { PONG_ACTIONS } from './pong-actions';
import { PONG_LOCAL_ACTIONS } from './pong-local-actions';
import { readPongRecord } from './pong-record-reading';
import { PONG_SHARED_ACTIONS } from './pong-shared-actions';
import { PONG_SIMULATION_FIXTURES } from './pong-simulation-fixtures';

export const PONG_HARNESS_GAME: SimulationHarnessGame = assertHarnessGame({
  label: 'Pong',
  shared: pongGameShared,
  client: pongGameClient,
  simulationFixtures: PONG_SIMULATION_FIXTURES,
  configurationChoices: ['3', '5'],
  readRecord: readPongRecord,
  actions: [...PONG_ACTIONS, ...PONG_LOCAL_ACTIONS, ...PONG_SHARED_ACTIONS],
});
