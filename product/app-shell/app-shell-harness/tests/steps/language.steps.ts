import {
  chooseLanguage,
  connectionLink,
  withoutConnectionShown,
} from '@product/app-shell-harness/app-settings';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { openSettings } from '@product/test-world-harness/shell-actions';

type World = Parameters<Parameters<typeof When>[1]>[0];

function choose(choice: 'pl' | 'ar' | 'device') {
  return async (w: World, actor: Actor) => {
    await w.s.apply(chooseLanguage, actor, choice);
  };
}

function seeConnectionLink(text: string) {
  return async (w: World, actor: Actor) => {
    await w.s.until((s) => connectionLink(s, actor), {
      pred: (shown) => shown?.includes(text) === true,
    });
  };
}

When('{actor} chooses Polish in Settings', choose('pl'));
When('{actor} chooses Arabic in Settings', choose('ar'));
When('{actor} chooses the device language in Settings', choose('device'));

Then(
  '{actor} sees the connection link in Polish',
  seeConnectionLink('Stan połączenia')
);
Then(
  '{actor} sees the connection link in Arabic',
  seeConnectionLink('حالة الاتصال')
);
Then(
  '{actor} sees the connection link in English on their English device',
  seeConnectionLink('Connection status')
);

Then('{actor} sees what works offline in Polish', async (w, actor: Actor) => {
  await w.s.until((s) => withoutConnectionShown(s, actor), {
    pred: (shown) =>
      shown?.includes('Twoje przestrzenie, gry solo i preferencje') === true,
  });
});

Given(
  '{actor} is signed in on her phone and laptop',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(signInWithGoogleAsAccount, 'laptop', actor);
  }
);

When('Alice opens Settings on her laptop', async (w) => {
  await w.s.apply(openSettings, 'laptop');
});

Then('Alice sees the connection link in Polish on her laptop', async (w) => {
  await w.s.until((s) => connectionLink(s, 'laptop'), {
    pred: (shown) => shown?.includes('Stan połączenia') === true,
  });
});
