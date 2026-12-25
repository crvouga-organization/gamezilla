import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { FEEDBACK_TARGET } from '@pkgs/feedback-harness-ts/feedback-target';
import { PEOPLE_TARGET } from '../src/targets';
import { APP_BOUNDS } from './app-bounds';

exploratorySuite([PEOPLE_TARGET], APP_BOUNDS);

exploratorySuite([FEEDBACK_TARGET], {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});
