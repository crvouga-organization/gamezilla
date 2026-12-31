import { expect } from '@playwright/test';
import { journey } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { settings } from './preferences';

async function language(d: Director) {
  const a = await settings(d);
  await d.step(
    ['polish', 'Language', 'A'],
    'Choose Polish and reload Settings',
    'The connection link stays in Polish',
    async () => {
      await a.hit('language-pl');
      await a.see(H.settingsConnection, 'Stan połączenia');
      await a.page.reload();
      await a.see(H.settingsConnection, 'Stan połączenia');
    }
  );
  await d.step(
    ['arabic', 'Connection', 'A'],
    'Choose Arabic, pause sync and open Connection status',
    'The page reads right to left and offers to work online',
    async () => {
      await a.hit('language-ar');
      await a.see(H.settingsConnection, 'حالة الاتصال');
      await a.hit(H.settingsWorkOfflineSwitch);
      await a.see(H.statusWorkOffline, 'المزامنة متوقفة مؤقتًا');
      await a.hit(H.settingsConnection);
      await a.see('connection-work-online', 'العمل عبر الإنترنت');
      await expect(a.page.locator('main[lang="ar"]')).toHaveAttribute(
        'dir',
        'rtl'
      );
    }
  );
  await d.step(
    ['device', 'Language', 'A'],
    'Resume sync and return to the device language',
    'The English device shows the connection link in English',
    async () => {
      await a.hit('connection-work-online');
      await a.absent(H.statusWorkOffline);
      await a.hit(H.navBack);
      await a.see(H.settingsConnection, 'حالة الاتصال');
      await a.hit('language-device');
      await a.see(H.settingsConnection, 'Connection status');
    }
  );
}
export const languagePlan: Plan = {
  spec: journey({
    id: 'language-support',
    title: 'Choose a language for Settings',
    description:
      'Check a saved language, work offline in Arabic and return to the device language.',
    roles: ['Guest'],
    states: ['Polish after reload', 'Arabic offline', 'English online'],
    features: ['settings', 'language-support'],
    routes: ['/', '/more', '/more/troubleshooting'],
    sources: ['app-shell/language'],
  }),
  perform: language,
};
