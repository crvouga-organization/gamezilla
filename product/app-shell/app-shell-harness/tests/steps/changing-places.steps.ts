import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  leaveAccount,
  returnToProfile,
} from '@product/app-shell-harness/journey-account';
import { firstPuzzle, search } from '@product/app-shell-harness/journey-play';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';

const { When, Then } = stepsFor<AppWorld>();
When(
  'a guest solves a chess puzzle in a new space and chooses the next puzzle',
  async (w) =>
    start(w, 'Solve a first puzzle and deliberately move on', firstPuzzle)
);
Then('the guest can play a different unsolved puzzle', async (w) =>
  finish(w, 'Solve a first puzzle and deliberately move on')
);
When(
  'a guest looks for a five-minute chess opponent in a new space',
  async (w) => start(w, 'A guest starts multiplayer search', search)
);
Then('the guest is waiting for an opponent without signing in', async (w) =>
  finish(w, 'A guest starts multiplayer search')
);
When('Alice signs back in with Google on a fresh device', async (w) =>
  start(w, 'Google sign-in preserves the profile', returnToProfile)
);
Then(
  'Alice sees the same profile name she chose on her first device',
  async (w) => finish(w, 'Google sign-in preserves the profile')
);
When(
  'Alice signs back in with Google and confirms signing out on the new device',
  async (w) => start(w, 'Signing out affects this device', leaveAccount)
);
Then(
  'the new device has a guest profile and the original one is still signed in',
  async (w) => finish(w, 'Signing out affects this device')
);
