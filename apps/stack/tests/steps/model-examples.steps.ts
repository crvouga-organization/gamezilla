import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { maintenance, notes, room } from './model-examples';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice saves her offline grocery list, removes it and then receives a delayed copy',
  async (w) =>
    start(w, 'Independent notes preserve offline writing and deletion', notes)
);
Then(
  'the list stays deleted for Alice on both devices even after they reconnect',
  async (w) =>
    finish(w, 'Independent notes preserve offline writing and deletion')
);
When(
  'White claims an empty room, adds one to its tally and runs out of time in a five-second match',
  async (w) =>
    start(w, 'Independent room ownership connects to its timed match', room)
);
Then(
  'Black wins and both players still see White’s room with a tally of one',
  async (w) =>
    finish(w, 'Independent room ownership connects to its timed match')
);
When(
  'a maintenance run stops after its first write, runs again and later retires an unused index on note writers',
  async (w) =>
    start(
      w,
      'Maintenance interruption, recovery and retirement stay explicit',
      maintenance
    )
);
Then(
  'the interrupted changes converge and only the eligible retired index disappears',
  async (w) =>
    finish(w, 'Maintenance interruption, recovery and retirement stay explicit')
);
