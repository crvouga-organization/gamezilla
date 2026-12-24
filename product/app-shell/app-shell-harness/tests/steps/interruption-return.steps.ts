import {
  bug,
  update,
} from '@product/app-shell-harness/journey-interruption-return';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { stepsFor } from '@platform/gherkin-shared/registry';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice sends a report about a frozen board while offline and reconnects without resubmitting',
  async (w) =>
    start(w, 'A bug report that cannot be sent yet still reaches the team', bug)
);
Then('the team receives the kept description exactly once', async (w) =>
  finish(w, 'A bug report that cannot be sent yet still reaches the team')
);
When(
  'a first visit fails offline, the connection returns and a required update replaces the outdated app',
  async (w) =>
    start(w, 'Opening offline and updating keep an app to return to', update)
);
Then(
  'the player can reopen Spaces and reach Settings on the updated app',
  async (w) =>
    finish(w, 'Opening offline and updating keep an app to return to')
);
