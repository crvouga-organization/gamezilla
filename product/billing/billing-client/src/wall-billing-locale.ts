// @io-wall-ok platform

import { type Accessor, createSignal, onCleanup } from 'solid-js';

function deviceLocale(): string | undefined {
  const browser = globalThis.navigator;
  return browser?.languages?.[0] ?? browser?.language;
}

export function useBillingLocale(): Accessor<string | undefined> {
  const [locale, setLocale] = createSignal(deviceLocale());
  const page = globalThis.window;
  const refresh = () => setLocale(deviceLocale());
  page?.addEventListener('languagechange', refresh);
  onCleanup(() => page?.removeEventListener('languagechange', refresh));
  return locale;
}
