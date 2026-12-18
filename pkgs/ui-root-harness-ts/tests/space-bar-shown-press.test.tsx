import { expect, mock, test } from 'bun:test';
import type { FramePort } from '@pkgs/clock-client-ts/solid';
import { SpaceShell } from '@pkgs/space-ui-client-ts/space-shell';
import { AppFrameChromeProvider } from '@pkgs/ui-root-client-ts/app-frame-chrome';
import { fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderUi } from './render';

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

function mountBar(width: number, onBack: () => void) {
  const screen = paintedScreen();
  const view = renderUi(
    () => (
      <AppFrameChromeProvider>
        <SpaceShell
          spaceName="Game night"
          title="Pick a game"
          onBack={onBack}
          onMembers={mock()}
          onSettings={mock()}
          onStop={mock()}
          onMinimize={mock()}
        >
          <p>{'Stage'}</p>
        </SpaceShell>
      </AppFrameChromeProvider>
    ),
    { width, frame: screen.port }
  );
  const back = (): HTMLElement =>
    within(within(view.container).getByRole('banner')).getByRole('button', {
      name: 'Back to spaces',
    });
  const paintThenRun = (): void => {
    screen.paint();
    view.clock.advance(0);
    flush();
  };
  return { back, paintThenRun };
}

function isShownPressed(button: HTMLElement): boolean {
  return (
    button.getAttribute('aria-busy') === 'true' ||
    button.getAttribute('data-pressed') === 'true'
  );
}

// regression: space-back-built-the-screen-before-the-tap-showed
test.each([1440, 390])(
  'at %ipx wide a tapped back control shows it is pressed before the screen is built',
  (width) => {
    const onBack = mock();
    const { back, paintThenRun } = mountBar(width, onBack);

    fireEvent.click(back());
    flush();

    expect(isShownPressed(back())).toBe(true);
    expect(onBack).not.toHaveBeenCalled();

    paintThenRun();

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(isShownPressed(back())).toBe(false);
  }
);
