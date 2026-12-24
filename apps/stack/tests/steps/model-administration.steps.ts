import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { loading, observatory } from './model-administration';

const { When, Then } = stepsFor<AppWorld>();
When(
  'an administrator watches Bob open his account, visits Cedar, changes the desired population from one to two and pauses Cedar',
  async (w) =>
    start(
      w,
      'The User Observatory shows people and Synthetic Users',
      observatory
    )
);
Then(
  'the live view followed Bob to his sign-in methods, the desired population is two and Cedar is paused',
  async (w) =>
    finish(w, 'The User Observatory shows people and Synthetic Users')
);
When(
  'an administrator retries a saved chess catalogue after an incomplete file interrupts the first addition',
  async (w) => start(w, 'Puzzle import refuses a silent failure', loading)
);
Then(
  'the team sees why the addition failed and the retry reports three puzzles added and two broken',
  async (w) => finish(w, 'Puzzle import refuses a silent failure')
);
