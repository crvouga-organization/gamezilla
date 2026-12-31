// @io-wall-ok platform

import { type Accessor, createSignal, onCleanup } from 'solid-js';

function deviceLanguages(): readonly string[] {
  const browser = globalThis.navigator;
  if (browser?.languages?.length) return browser.languages;
  return browser?.language ? [browser.language] : [];
}

export function useDeviceLanguages(): Accessor<readonly string[]> {
  const [languages, setLanguages] = createSignal(deviceLanguages());
  const page = globalThis.window;
  const refresh = () => setLanguages(deviceLanguages());
  page?.addEventListener('languagechange', refresh);
  onCleanup(() => page?.removeEventListener('languagechange', refresh));
  return languages;
}
