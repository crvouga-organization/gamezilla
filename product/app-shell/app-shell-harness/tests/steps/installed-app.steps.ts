import { expect } from 'bun:test';
import { createInstallOffer } from '@product/app-root-client/wall-install-offer';
import { firstVisit } from '@product/app-shell-harness/journey-offline-install';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  type HarnessWorld,
  recall,
  remember,
} from '@product/test-world-harness/spec-world';

class BrowserOffer {
  readonly host = new EventTarget();
  readonly offer = createInstallOffer();
  prompts = 0;
  constructor() {
    this.offer.listen(this.host);
    this.host.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          this.prompts++;
        },
      })
    );
  }
}

function browser(w: HarnessWorld) {
  const current = recall(w, 'browser-offer');
  if (!(current instanceof BrowserOffer))
    throw new Error('Missing installation offer');
  return current;
}

Given("Alice's device offers her installation", (w) => {
  const current = remember(w, 'browser-offer', new BrowserOffer());
  expect(current.offer.available()).toBe(true);
  expect(current.prompts).toBe(0);
});
When('Alice chooses installation after her games are saved', async (w) => {
  const visit = await firstVisit();
  await visit.connect();
  browser(w).offer.prompt();
});
When('Alice completes installation from her device', (w) => {
  browser(w).host.dispatchEvent(new Event('appinstalled'));
});
Then("Alice's device asks her once to confirm installation", (w) => {
  expect(browser(w).prompts).toBe(1);
});
Then('the app has not offered Alice installation', (w) => {
  expect(browser(w).prompts).toBe(0);
});
Then('the installation invitation is gone', (w) => {
  expect(browser(w).offer.available()).toBe(false);
});
Given('the app has been saved for offline play', async (w) => {
  const visit = await firstVisit();
  await visit.connect();
  remember(w, 'open-saved', visit.reopen);
});
When('Alice reopens it while the network appears connected', async (w) => {
  const reopen = recall(w, 'open-saved');
  if (typeof reopen !== 'function') throw new Error('Missing saved app');
  remember(w, 'opened-locally', await reopen());
});
Then('the saved opening is used without a network request', (w) => {
  expect(recall(w, 'opened-locally')).toBe(true);
});
