import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ScreenBaseHeader } from '@pkgs/ui-root-client-ts/screen-base-header';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { flush } from 'solid-js';

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

function header() {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  let wentBack = 0;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={screen.port}>
      <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
        <ScreenBaseHeader
          breadcrumbs={[
            {
              name: 'Games',
              onClick: () => {
                wentBack += 1;
              },
            },
            { name: 'Chess' },
          ]}
        />
      </ThemeProvider>
    </ClockProvider>
  ));
  const back = (): HTMLElement => view.getByTestId('nav-back');
  const paintThenRun = (): void => {
    screen.paint();
    clock.advance(0);
    flush();
  };
  return { view, back, went: () => wentBack, paintThenRun };
}

// regression: back-built-the-screen-before-the-tap-showed
test('a tapped back button shows it is going back before the screen is built', () => {
  const { view, back, went, paintThenRun } = header();

  back().click();
  flush();

  expect(back().getAttribute('aria-busy')).toBe('true');
  expect(went()).toBe(0);

  paintThenRun();

  expect(went()).toBe(1);
  expect(back().getAttribute('aria-busy')).toBeNull();
  view.unmount();
});

test('two quick taps on back go back once', () => {
  const { view, back, went, paintThenRun } = header();

  back().click();
  flush();
  back().click();
  flush();
  paintThenRun();

  expect(went()).toBe(1);
  view.unmount();
});

test('back goes at once where no frame is synchronised with paint', () => {
  let wentBack = 0;
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
      <ScreenBaseHeader
        breadcrumbs={[
          {
            name: 'Games',
            onClick: () => {
              wentBack += 1;
            },
          },
          { name: 'Chess' },
        ]}
      />
    </ThemeProvider>
  ));

  view.getByTestId('nav-back').click();
  flush();

  expect(wentBack).toBe(1);
  view.unmount();
});
