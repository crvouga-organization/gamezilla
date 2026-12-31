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

for (const [language, choice] of [
  ['Polish', 'pl'],
  ['Arabic', 'ar'],
  ['the device language', 'device'],
] as const) {
  When(`{actor} chooses ${language} in Settings`, async (w, actor: Actor) => {
    await w.s.apply(chooseLanguage, actor, choice);
  });
}

for (const [language, text] of [
  ['Polish', 'Stan połączenia'],
  ['Arabic', 'حالة الاتصال'],
  ['English on their English device', 'Connection status'],
] as const) {
  Then(
    `{actor} sees the connection link in ${language}`,
    async (w, actor: Actor) => {
      await w.s.until((s) => connectionLink(s, actor), {
        pred: (shown) => shown?.includes(text) === true,
      });
    }
  );
}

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
