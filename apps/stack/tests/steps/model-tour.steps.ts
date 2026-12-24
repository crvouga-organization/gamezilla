import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { tour } from './model-tour';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice connects Apple, downloads her data, starts a trial, makes a friend, practices a puzzle and plays a bot and a person before reporting a bug',
  async (w) => start(w, 'Explore the whole product', tour)
);
Then(
  'after reconnecting and the team checking the catalogue, test tools and live activity, Alice returns to Spaces signed in to the same account',
  async (w) => finish(w, 'Explore the whole product')
);
