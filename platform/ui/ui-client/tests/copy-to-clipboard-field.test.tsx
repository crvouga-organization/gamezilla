import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import {
  CopyToClipboardField,
  DEFAULT_COPIED_RESET_MS,
} from '@platform/ui-client/copy-to-clipboard-field';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

test('a denied copy clears earlier success and a retry gets its full confirmation time', async () => {
  const { clock, timers } = createHarnessClock();
  const copy = mock(() => Promise.resolve());
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <CopyToClipboardField value="example" copy={copy} />
      </ThemeProvider>
    </ClockProvider>
  ));
  const button = view.getByRole('button', {
    name: 'Copy to clipboard example',
  });
  const status = view.getByRole('status');
  const press = async () => {
    button.click();
    await waitQuiescence();
    flush();
  };
  const advance = (ms: number) => {
    clock.advance(ms);
    flush();
  };
  button.focus();
  await press();
  expect(button).toHaveAttribute('data-copied', 'true');
  expect(status).toHaveTextContent('Copied to clipboard');

  const half = DEFAULT_COPIED_RESET_MS / 2;
  advance(half);
  copy.mockRejectedValueOnce(new Error('Clipboard unavailable'));
  await press();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('data-copied', 'false');
  expect(button).toHaveAccessibleName('Copy to clipboard example');
  expect(status).toBeEmptyDOMElement();

  await press();
  advance(half);
  expect(button).toHaveAttribute('data-copied', 'true');
  advance(half - 1);
  expect(status).toHaveTextContent('Copied to clipboard');
  advance(1);
  expect(button).toHaveAttribute('data-copied', 'false');
  expect(status).toBeEmptyDOMElement();
  expect(copy).toHaveBeenCalledTimes(3);
});
