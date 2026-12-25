import { bindDecisions } from '@platform/dmn-shared/registry';
import { puzzleContentDecisionLayers } from '@product/game-puzzle-harness/puzzle-decision-layers';

bindDecisions({
  spec: 'puzzle-content-access',
  layers: puzzleContentDecisionLayers(),
});
