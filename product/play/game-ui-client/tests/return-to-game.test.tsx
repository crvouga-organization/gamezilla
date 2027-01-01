import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { GameMenuScreen } from '@product/game-ui-client/game-menu-screen';
import { ResumeGame } from '@product/game-ui-client/return-to-game';
import { cleanup, fireEvent, waitFor } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function mount(
  width: number,
  scope: 'application' | 'matchmaking' | 'space',
  onReturn: () => void = () => undefined
): Element {
  const { container } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width, height: 900 }}>
      <ResumeGame
        scope={scope}
        required={false}
        kind="custom"
        testId="return-to-game"
        onReturn={onReturn}
      />
    </ThemeProvider>
  ));
  const root = container.querySelector('[data-testid="return-to-game"]');
  if (root === null) throw new Error('ResumeGame not rendered');
  return root;
}

test('its one command returns to the game', () => {
  let returned = 0;
  const root = mount(390, 'application', () => {
    returned += 1;
  });
  const go = root.querySelector('[data-testid="return-to-game-go"]');
  if (go === null) throw new Error('no command');
  expect(go.textContent).toContain('Return to your game');
  fireEvent.click(go);
  expect(returned).toBe(1);
  expect(root.getAttribute('data-kind')).toBe('custom');
});

test('docked: flush and stacked on compact, a card-shaped row on wide', () => {
  const compact = mount(390, 'application');
  expect(compact.getAttribute('data-placement')).toBe('dock');
  expect(compact.classList.contains('rounded-none')).toBe(true);
  expect(compact.classList.contains('flex-col')).toBe(true);
  cleanup();
  const wide = mount(1440, 'application');
  expect(wide.classList.contains('rounded-card')).toBe(true);
  expect(wide.classList.contains('flex-row')).toBe(true);
});

test('inline: a card whose command runs its full width', () => {
  const root = mount(390, 'matchmaking');
  expect(root.getAttribute('data-placement')).toBe('inline');
  expect(root.classList.contains('flex-col')).toBe(true);
  expect(root.classList.contains('rounded-card')).toBe(true);
});

test('compact matchmaking keeps a short return command and names the matched game', () => {
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 320, height: 568 }}>
      <ResumeGame
        scope="matchmaking"
        required
        kind="matched"
        onReturn={() => undefined}
      />
    </ThemeProvider>
  ));
  expect(
    view.getByRole('button', { name: 'Return to your matched game' })
      .textContent
  ).toBe('Return to your match');
});

test('a late space return card only reserves room in the menu while it is showing', async () => {
  const [waiting, setWaiting] = createSignal(false);
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 320, height: 568 }}>
      <Show when={waiting()}>
        <ResumeGame
          scope="space"
          required={false}
          kind="custom"
          onReturn={() => undefined}
        />
      </Show>
      <GameMenuScreen
        screenId="game-home"
        gameId="chess"
        title="Chess"
        choices={[]}
        dataSet={{ testid: 'menu' }}
      />
    </ThemeProvider>
  ));
  const menu = view.getByTestId('menu');
  const scroll = present(
    menu.querySelector<HTMLElement>('[data-lobby-scroll]'),
    'game menu scroller'
  );
  menu.getBoundingClientRect = () => new DOMRect(0, 57, 320, 511);
  expect(scroll.style.marginBlockEnd).toBe('');
  scroll.removeAttribute('data-component');
  setWaiting(true);
  flush();
  const stack = present(
    document.querySelector('[data-kind="space-return"]'),
    'space return alert'
  );
  stack.removeAttribute('data-component');
  for (const tag of stack.querySelectorAll('[data-component]'))
    tag.removeAttribute('data-component');
  stack.getBoundingClientRect = () => new DOMRect(16, 436, 288, 116);
  await waitFor(() => {
    expect(
      Number.parseFloat(scroll.style.marginBlockEnd)
    ).toBeGreaterThanOrEqual(568 - 436);
  });
  setWaiting(false);
  flush();
  await waitFor(() => expect(scroll.style.marginBlockEnd).toBe(''));
});
