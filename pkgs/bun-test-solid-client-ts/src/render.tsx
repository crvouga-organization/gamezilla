import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

import { withTestI18n } from './test-i18n';

export type RenderResult = ReturnType<typeof render>;

export function renderWithI18n(ui: () => JSX.Element): RenderResult {
  return render(withTestI18n(ui));
}
