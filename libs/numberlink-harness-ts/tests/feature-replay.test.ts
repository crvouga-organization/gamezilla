import { puzzleFeatureReplay } from '@libs/game-puzzle-harness-ts/feature-replay';
import {
  NUMBERLINK,
  NUMBERLINK_TARGET,
} from '@libs/numberlink-harness-ts/numberlink-system';
import './steps/index';
import { useNumberlinkWorld } from './steps/world';

const featureUri = 'specs/numberlink/complete-and-edit.feature';
puzzleFeatureReplay({
  definition: NUMBERLINK,
  target: NUMBERLINK_TARGET,
  useWorld: useNumberlinkWorld,
  source: await Bun.file(
    new URL(`../../../${featureUri}`, import.meta.url)
  ).text(),
  featureUri,
  packageName: '@libs/numberlink-harness-ts',
  story: 'Connecting the last pair completes a covered board',
  actions: ['openNumberlink', 'drawNumberlinkPath', 'drawNumberlinkPath'],
});
