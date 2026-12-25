import { expect, test } from 'bun:test';
import { Button } from '@platform/ui-client/button';
import { IconButton } from '@platform/ui-client/icon-button';
import { StackHorizontal, StackVertical } from '@platform/ui-client/stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

test('a text button fills its line until another control shares the row', async () => {
  const style = document.createElement('style');
  style.textContent = await Bun.file(
    new URL('../src/button-layout.css', import.meta.url)
  ).text();
  document.head.append(style);
  const [paired, pair] = createSignal(false);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 320, height: 480 }}>
      <StackHorizontal>
        <Button title="Join" />
        <Show when={paired()}>
          <Button title="Start" />
        </Show>
      </StackHorizontal>
      <StackHorizontal>
        <IconButton tooltip="none" label="Close">
          ×
        </IconButton>
      </StackHorizontal>
      <StackVertical align="center">
        <span>Ready</span>
        <Button title="Continue" />
      </StackVertical>
    </ThemeProvider>
  ));
  try {
    const join = view.getByRole('button', { name: 'Join' });
    expect(getComputedStyle(join).width).toBe('100%');
    expect(
      getComputedStyle(view.getByRole('button', { name: 'Close' })).width
    ).not.toBe('100%');
    expect(
      getComputedStyle(view.getByRole('button', { name: 'Continue' })).alignSelf
    ).toBe('stretch');
    pair(true);
    flush();
    expect(getComputedStyle(join).width).not.toBe('100%');
  } finally {
    view.unmount();
    style.remove();
  }
});
