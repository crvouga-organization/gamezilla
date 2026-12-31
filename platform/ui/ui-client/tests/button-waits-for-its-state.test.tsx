import { expect, mock, test } from 'bun:test';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import { Button } from '@platform/ui-client/button';
import { FloatingActionButton } from '@platform/ui-client/floating-action-button';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { fireEvent, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  Loading,
  useContext,
} from 'solid-js';

const DERIVATIONS = 12;

const BUTTONS: Readonly<
  Record<string, (disabled: Accessor<boolean>) => JSX.Element>
> = {
  Button: (disabled) => <Button title="Save" disabled={disabled()} />,
  FloatingActionButton: (disabled) => (
    <FloatingActionButton aria-label="Save" disabled={disabled()} />
  ),
};

const derived = (source: Accessor<boolean>): Accessor<boolean> =>
  Array.from({ length: DERIVATIONS }).reduce<Accessor<boolean>>(
    (before) => createMemo(() => before()),
    source
  );

async function appearing(
  show: (disabled: Accessor<boolean>) => JSX.Element,
  isDisabled: boolean
): Promise<HTMLButtonElement | null> {
  const answer = Promise.withResolvers<boolean>();
  const view = render(() => {
    const disabled = derived(createMemo(() => answer.promise));
    return (
      <ThemeProvider>
        <Loading fallback="Wait">{show(disabled)}</Loading>
      </ThemeProvider>
    );
  });
  expect(view.container.textContent).toBe('Wait');
  answer.resolve(isDisabled);
  await waitQuiescence();
  return view.container.querySelector('button');
}

// regression: opening-a-page-directly-crashed-its-buttons
for (const [name, show] of Object.entries(BUTTONS))
  test(`a ${name} appears once it is known whether people may press it`, async () => {
    expect(await appearing(show, true)).toMatchObject({ disabled: true });
    expect(await appearing(show, false)).toMatchObject({ disabled: false });
  });

test('pressing a FloatingActionButton builds nothing from the props it was given', () => {
  const Shop = createContext<string>();
  const Offer = (): JSX.Element => <i>{useContext(Shop)}</i>;
  const pressed = mock();
  const view = render(() => (
    <ThemeProvider>
      <Shop value="open">
        <FloatingActionButton
          aria-label="Buy"
          intent={Offer() === undefined ? 'neutral' : 'primary'}
          onClick={pressed}
        />
      </Shop>
    </ThemeProvider>
  ));
  fireEvent.click(view.getByRole('button', { name: 'Buy' }));
  expect(pressed).toHaveBeenCalledTimes(1);
});
