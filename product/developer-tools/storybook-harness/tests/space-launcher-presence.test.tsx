import { expect, test } from 'bun:test';
import { SpaceLauncher } from '@product/space-ui-client/space-launcher';
import { SpaceSessionStatusProvider } from '@product/space-ui-client/space-shell';
import { screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';
import { HOST_CAN } from './space-test-fixtures';

test.each([390, 1440])(
  'the picker omits the roster before and during a pause at %ipx',
  (width) => {
    const [paused, setPaused] = createSignal(false);
    const { container } = renderUi(
      () => (
        <SpaceSessionStatusProvider
          content={null}
          readOnly={paused()}
          paused={paused()}
        >
          <SpaceLauncher
            can={HOST_CAN}
            hostName="bob"
            present={2}
            games={[
              {
                key: 'chess',
                name: 'Chess',
                players: { counts: [2], bots: true },
              },
            ]}
          />
        </SpaceSessionStatusProvider>
      ),
      { width }
    );

    expect(screen.getByRole('heading', { name: 'Pick a game' })).toBeDefined();
    expect(container.textContent).not.toMatch(/Pick a game for \d+ players/);

    expect(screen.queryByRole('region', { name: 'In this space' })).toBeNull();
    expect(container.querySelector('[data-member]')).toBeNull();
    setPaused(true);
    flush();
    expect(screen.queryByRole('region', { name: 'In this space' })).toBeNull();
  }
);
