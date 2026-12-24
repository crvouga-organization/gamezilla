import { puzzleContentDecisionLayers } from '@product/game-puzzle-harness/puzzle-decision-layers';
import { bindDecisions } from '@platform/dmn-shared/registry';

bindDecisions({
  spec: 'puzzle-content-access',
  layers: puzzleContentDecisionLayers(),
});
