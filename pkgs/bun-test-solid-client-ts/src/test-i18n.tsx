import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import type { JSX } from '@solidjs/web';

export function withTestI18n(ui: () => JSX.Element): () => JSX.Element {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return () => <I18nProvider i18n={i18n}>{ui()}</I18nProvider>;
}
