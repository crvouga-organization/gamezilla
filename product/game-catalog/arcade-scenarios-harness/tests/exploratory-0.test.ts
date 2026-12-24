import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  INPUT_QUEUE_TARGET,
  MATCH_TARGETS,
  ROOM_TARGETS,
} from '../src/targets';

exploratorySuite([...MATCH_TARGETS, INPUT_QUEUE_TARGET], {
  seed: 'pull-request',
  batches: 10,
  scenariosPerBatch: 8,
});

exploratorySuite(ROOM_TARGETS, {
  seed: 'pull-request',
  strategies: ['rare', 'faults'],
  batches: 2,
  scenariosPerBatch: 8,
});
