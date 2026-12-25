import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { loading, observatory } from './model-administration';

const { When, Then } = stepsFor<AppWorld>();
When('an administrator watches Bob open his account', async (w) =>
  start(w, 'The User Observatory shows who is online', observatory)
);
Then('the live view followed Bob to his sign-in methods', async (w) =>
  finish(w, 'The User Observatory shows who is online')
);
When(
  'an administrator retries a saved chess catalogue after an incomplete file interrupts the first addition',
  async (w) => start(w, 'Puzzle import refuses a silent failure', loading)
);
Then(
  'the team sees why the addition failed and the retry reports three puzzles added and two broken',
  async (w) => finish(w, 'Puzzle import refuses a silent failure')
);
