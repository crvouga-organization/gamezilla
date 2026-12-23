import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { parameters } from '@platform/chess-board-client/testing/space-preview';
import meta from '@platform/chess-board-client/testing/story';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import space from '@platform/space-ui-client/space-in-game-template/space-in-game-template.stories';
import { ThemeProvider } from '@platform/ui-client/theme-context';

// regression: storybook-clock-context-child-spread
test('the initial chess story mounts once inside its real injected providers', () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_700_000_000_000 });
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>{meta.render(meta.args)}</ThemeProvider>
    </ClockProvider>
  ));
  expect(
    view.container.querySelectorAll('[data-component="ChessBoard"]')
  ).toHaveLength(1);
  view.unmount();
});

test('the space screen renders the chess example supplied by its preview', () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        {space.render(space.args, {
          globals: { spaceGame: 'chess' },
          parameters,
        })}
      </ThemeProvider>
    </ClockProvider>
  ));
  expect(
    view.container.querySelectorAll('[data-component="ChessBoard"]')
  ).toHaveLength(1);
  view.unmount();
});

test('composing the chess screen without its preview names the missing annotation', () => {
  expect(() =>
    space.render(space.args, {
      globals: { spaceGame: 'chess' },
      parameters: {},
    })
  ).toThrow('chess preview annotation');
});

test.each(['light-cycles', 'chess', 'hearts', 'battleship', 'word-tiles'])(
  'the %s guest sees who is offline and can leave while play is paused',
  (spaceGame) => {
    const { clock, timers } = createHarnessClock();
    const view = renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <ThemeProvider>
          {space.render(space.args, {
            globals: { spaceGame, spaceViewpoint: 'guestHostOffline' },
            parameters,
          })}
        </ThemeProvider>
      </ClockProvider>
    ));
    try {
      const notice = document.querySelector(
        '[data-testid="space-host-offline"]'
      );
      expect(notice?.textContent).toContain('bob is offline');
      expect(notice?.textContent).toContain('Reconnecting automatically');
      const actions = view.getByRole('group', { name: 'Game actions' });
      expect(actions.closest('fieldset')?.disabled).toBe(true);
      expect(actions.querySelector('button')).toBeNull();
      expect(actions.textContent).toContain('Paused');
      expect(
        view
          .getByRole('button', { name: 'Leave space' })
          .hasAttribute('disabled')
      ).toBe(false);
      if (spaceGame === 'light-cycles') {
        expect(
          view
            .getByTestId('space-light-cycles-arena')
            .getAttribute('data-interactive')
        ).toBe('false');
      }
    } finally {
      view.unmount();
    }
  }
);
