import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { FormScreen } from '@platform/ui-client/form-screen';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSignal, flush } from 'solid-js';

function openForm(width: number) {
  const [reading, setReading] = createSignal(true);
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider fixedLayout={{ width, height: 800 }}>
        <FormScreen
          screenId="details"
          breadcrumbs={[{ name: 'Details' }]}
          reading={reading()}
          submit={{
            label: 'Save',
            disabled: reading(),
            operation: () => Promise.resolve(),
          }}
        >
          <p>{'The form'}</p>
        </FormScreen>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  return {
    offered: () =>
      view.getByText('Save').closest('form')?.dataset['grows'] === 'false',
    arrive() {
      setReading(false);
      flush();
    },
    close: view.unmount,
  };
}

test.each([
  ['wait where they stand after the form', 1440, false],
  ['stay offered at the foot of a phone', 390, true],
] as const)(
  'actions of a form that is still being read %s',
  (_place, width, offeredAtOnce) => {
    const form = openForm(width);
    try {
      expect(form.offered()).toBe(offeredAtOnce);
      form.arrive();
      expect(form.offered()).toBe(true);
    } finally {
      form.close();
    }
  }
);

test('the whole bar of a form that still grows is hidden, not only its buttons', () => {
  const css = readFileSync(
    new URL('../src/screen-layouts.module.css', import.meta.url),
    'utf8'
  );
  expect(css).toMatch(
    /\.form\[data-grows="true"\] \[data-component="ScreenFooter"\] \{\s*visibility: hidden;/
  );
});
