import { battleshipBoard, battleshipMoments } from './battleship-script';
import { connectFourBoard, connectFourMoments } from './connect-four-script';
import { heartsBoard, heartsMoments } from './hearts-script';
import { lightCyclesBoard, lightCyclesMoments } from './light-cycles-script';
import { pongBoard, pongMoments } from './pong-script';
import { quoridorBoard, quoridorMoments } from './quoridor-script';
import { wordTilesBoard, wordTilesMoments } from './word-tiles-script';

export const tableScript = {
  ...connectFourBoard,
  ...battleshipBoard,
  ...heartsBoard,
  ...quoridorBoard,
  ...wordTilesBoard,
  ...pongBoard,
  ...lightCyclesBoard,
} as const;

export const tableMoments = {
  ...connectFourMoments,
  ...battleshipMoments,
  ...heartsMoments,
  ...quoridorMoments,
  ...wordTilesMoments,
  ...pongMoments,
  ...lightCyclesMoments,
} as const;
