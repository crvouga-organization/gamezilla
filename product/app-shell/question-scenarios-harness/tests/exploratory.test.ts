import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { QUESTION_TARGETS } from '../src/targets';
import { playedByOthers } from './scenario-players';

exploratorySuite(QUESTION_TARGETS, {
  seed: 'pr-3',
  batches: 5,
  schedulesPerBase: 2,
  scenariosPerBatch: 18,
  auditShare: 0.05,
  minimizingReplays: 20,
  playAhead: playedByOthers(),
});
