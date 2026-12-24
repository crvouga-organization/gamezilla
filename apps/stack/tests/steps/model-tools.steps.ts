import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { notebook, release, restore } from './model-tools';

const { When, Then } = stepsFor<AppWorld>();
When(
  'the team saves Alice and Bob’s apps, changes Alice’s app and tries an incompatible checkpoint before restoring the saved one',
  async (w) =>
    start(w, 'Test worlds and checkpoints keep independent devices', restore)
);
Then(
  'the incompatible checkpoint is unavailable, both saved apps return and Bob’s device is selected',
  async (w) => finish(w, 'Test worlds and checkpoints keep independent devices')
);
When(
  'the team duplicates a broken question on Alice’s device, runs the copy, corrects it to ask about spaces and retries',
  async (w) => start(w, 'A notebook copy waits for its own answer', notebook)
);
Then(
  'the corrected copy answers independently and the original question is unchanged',
  async (w) => finish(w, 'A notebook copy waits for its own answer')
);
When(
  'the team checks this edition using the previous edition’s pass and then supplies current automated evidence',
  async (w) =>
    start(w, 'A release refusal cannot be cleared by old evidence', release)
);
Then(
  'the earlier pass is refused and only the new evidence permits this edition',
  async (w) => finish(w, 'A release refusal cannot be cleared by old evidence')
);
