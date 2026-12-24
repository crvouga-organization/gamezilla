import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import {
  archive,
  remove,
} from '@product/app-shell-harness/journey-social-return';
import { stepsFor } from '@platform/gherkin-shared/registry';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice accepts Bob’s request, finds Bob in her friends and confirms removal',
  async (w) =>
    start(
      w,
      'An incoming friendship becomes discoverable and can be removed',
      remove
    )
);
Then(
  'Alice can ask Bob again and Bob is absent from her friends list',
  async (w) =>
    finish(w, 'An incoming friendship becomes discoverable and can be removed')
);
When(
  'Alice opens Bob’s request, tries to accept while offline, retries online and Bob archives the acceptance notice',
  async (w) => start(w, 'Inbox outcomes do not revive ended requests', archive)
);
Then(
  'the request stays out of her inbox, the notice stays out of his and their friendship remains',
  async (w) => finish(w, 'Inbox outcomes do not revive ended requests')
);
