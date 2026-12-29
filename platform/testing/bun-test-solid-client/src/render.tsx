import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

export type RenderResult = ReturnType<typeof render>;

export function renderWithI18n(
  ui: () => JSX.Element,
  options?: { readonly container?: HTMLElement | undefined }
): RenderResult {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return render(
    () => <I18nProvider i18n={i18n}>{ui()}</I18nProvider>,
    options?.container === undefined ? {} : { container: options.container }
  );
}

const MAX_SETTLE_STEPS = 40;

export async function renderMarkup(
  ui: () => JSX.Element,
  isReady: (container: HTMLElement) => boolean
): Promise<string> {
  const view = render(ui);
  try {
    for (let step = 0; step < MAX_SETTLE_STEPS; step++) {
      flush();
      if (isReady(view.container)) break;
      await Promise.resolve();
    }
    flush();
    return view.container.innerHTML;
  } finally {
    view.unmount();
  }
}
