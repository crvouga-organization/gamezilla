import { puzzleFeatureReplay } from '@product/game-puzzle-harness/feature-replay';
import {
  NUMBERLINK,
  NUMBERLINK_TARGET,
} from '@product/numberlink-harness/numberlink-system';
import './steps/index';
import { useNumberlinkWorld } from './steps/world';

const featureUri = 'product/games/numberlink/specs/complete-and-edit.feature';
puzzleFeatureReplay({
  definition: NUMBERLINK,
  target: NUMBERLINK_TARGET,
  useWorld: useNumberlinkWorld,
  source: await Bun.file(
    new URL(`../../../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@product/numberlink-harness',
  story: 'Connecting the last pair completes a covered board',
  actions: ['openNumberlink', 'drawNumberlinkPath', 'drawNumberlinkPath'],
});
