import {
  assertHarnessGame,
  type SimulationHarnessGame,
} from '@product/game-session-harness/harness-game';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from '@product/light-cycles-client/light-cycles-game-client';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import { LIGHT_CYCLES_ACTIONS } from './light-cycles-actions';
import { readLightCyclesRecord } from './light-cycles-record-reading';
import { lightCyclesSimulationFixtures } from './light-cycles-simulation-fixtures';

export const LIGHT_CYCLES_DUEL_HARNESS_GAME: SimulationHarnessGame =
  assertHarnessGame({
    label: 'Light Cycles Duel',
    shared: lightCyclesDuelShared,
    client: lightCyclesDuelClient,
    simulationFixtures: lightCyclesSimulationFixtures(2),
    configurationChoices: ['2', '3'],
    readRecord: readLightCyclesRecord,
    actions: LIGHT_CYCLES_ACTIONS,
  });

export const LIGHT_CYCLES_TRIO_HARNESS_GAME: SimulationHarnessGame =
  assertHarnessGame({
    label: 'Light Cycles Trio',
    shared: lightCyclesTrioShared,
    client: lightCyclesTrioClient,
    simulationFixtures: lightCyclesSimulationFixtures(3),
    configurationChoices: ['2', '3'],
    readRecord: readLightCyclesRecord,
    actions: LIGHT_CYCLES_ACTIONS,
  });

export const LIGHT_CYCLES_QUAD_HARNESS_GAME: SimulationHarnessGame =
  assertHarnessGame({
    label: 'Light Cycles Quad',
    shared: lightCyclesQuadShared,
    client: lightCyclesQuadClient,
    simulationFixtures: lightCyclesSimulationFixtures(4),
    configurationChoices: ['2', '3'],
    readRecord: readLightCyclesRecord,
    actions: LIGHT_CYCLES_ACTIONS,
  });
