import { expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asLocalized } from '@platform/i18n-shared/localized-string';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { CodeEditor } from '@platform/ui-inspection-client/code-editor';
import { render } from '@solidjs/testing-library';
import { createAgent } from '@ui-sdk/solid/agent';
import { createSignal } from 'solid-js';

test('an agent edits highlighted source', async () => {
  const agent = createAgent();
  const [source, setSource] = createSignal('');
  const time = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const view = render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <ThemeProvider fixedLayout={{ width: 800, height: 600 }}>
          <CodeEditor
            aria-label={asLocalized('Rules')}
            value={source()}
            onChangeText={setSource}
            tokenize={() => []}
          />
        </ThemeProvider>
      </ClockProvider>
    </I18nProvider>
  ));
  const result = await agent.act({
    steps: [{ ref: 'Rules', action: 'setValue', args: ['score + 1'] }],
  });
  expect(result.error?.message).toBeUndefined();
  expect(view.getByRole('textbox', { name: 'Rules' })).toHaveValue('score + 1');
  view.unmount();
});
