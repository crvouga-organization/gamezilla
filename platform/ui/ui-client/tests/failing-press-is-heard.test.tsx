import { expect, test } from 'bun:test';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import { hearStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { Button } from '@platform/ui-client/button';
import { SdkButton } from '@platform/ui-client/button-parts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { fireEvent, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

const REFUSED = new Error('the press failed');

async function heardWhenPressed(control: () => JSX.Element): Promise<{
  readonly heard: readonly unknown[];
  readonly button: HTMLElement;
}> {
  const heard: unknown[] = [];
  const hearing = hearStrayErrors((error) => heard.push(error));
  const view = render(() => <ThemeProvider>{control()}</ThemeProvider>);
  const button = view.getByRole('button');
  try {
    fireEvent.click(button);
    await waitQuiescence();
  } finally {
    hearing.stop();
  }
  return { heard, button };
}

// regression: a-failing-press-was-silent-in-production
test('a press that throws is heard as an uncaught error', async () => {
  const fail = (): void => {
    throw REFUSED;
  };
  const { heard } = await heardWhenPressed(() => (
    <Button title="Save" onClick={fail} />
  ));
  expect(heard).toEqual([REFUSED]);
});

test('a press whose work is refused later is heard once and frees the button', async () => {
  const { heard, button } = await heardWhenPressed(() => (
    <SdkButton onClick={() => Promise.reject(REFUSED)}>Save</SdkButton>
  ));
  expect(heard).toEqual([REFUSED]);
  expect(button).not.toHaveAttribute('aria-busy');
});

test('a press that works is not heard, now or later', async () => {
  const presses: string[] = [];
  const press = (): void => {
    presses.push('now');
  };
  const pressLater = async (): Promise<void> => {
    await Promise.resolve();
    presses.push('later');
  };
  for (const control of [
    () => <SdkButton onClick={press}>Save</SdkButton>,
    () => <SdkButton onClick={pressLater}>Save</SdkButton>,
    () => <SdkButton>Save</SdkButton>,
  ]) {
    const { heard, button } = await heardWhenPressed(control);
    expect(heard).toEqual([]);
    button.remove();
  }
  expect(presses).toEqual(['now', 'later']);
});
