import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  everywhere,
  host,
  refused,
  sound,
} from '@product/app-shell-harness/journey-manage';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';

const { When, Then } = stepsFor<AppWorld>();
When('Alice checks her two devices and signs out everywhere', async (w) =>
  start(
    w,
    "Signing out everywhere clears this device's current identity",
    everywhere
  )
);
Then(
  'this device shows a guest profile and neither device can use the account',
  async (w) =>
    finish(w, "Signing out everywhere clears this device's current identity")
);
When('Alice corrects a taken profile name from bob to alice_club', async (w) =>
  start(w, 'A refused profile edit can be corrected', refused)
);
Then('her profile shows alice_club and Bob keeps his name', async (w) =>
  finish(w, 'A refused profile edit can be corrected')
);
When(
  'Alice turns off sounds and reopens the app to check its version',
  async (w) => start(w, 'Device preferences survive closing the app', sound)
);
Then(
  'the same account is signed in, sounds stay off and About shows the installed version',
  async (w) => finish(w, 'Device preferences survive closing the app')
);
When(
  'a host copies a new space link, corrects a refused name to Friday puzzles and stops the space',
  async (w) => start(w, 'Host, share, rename and stop a space', host)
);
Then(
  'the link was for that space and the host is back in the lobby',
  async (w) => finish(w, 'Host, share, rename and stop a space')
);
