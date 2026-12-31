import { afterEach, expect, test } from 'bun:test';
import { CONNECTION_LOSS_SETTLE_MS } from '@product/game-session-client/settled-connection-loss';
import { cleanup, screen } from '@solidjs/testing-library';
import { mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

test('holding search while the space room syncs disables Find without flashing the offline dock line', () => {
  const view = mountScreen({
    stage: 'idle',
    width: 390,
    props: { online: true, devicePending: true },
  });
  const dock = view.container.querySelector('[data-component="GameLobbyDock"]');
  expect(screen.getByTestId('multiplayer-find')).toBeDisabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  const said = dock?.textContent;
  expect(said).toContain('Find an opponent');

  view.set({ devicePending: false });
  expect(screen.getByTestId('multiplayer-find')).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  expect(dock?.textContent).toBe(said ?? '');
});

// regression: find-dock-jumps-on-a-connection-blip
test('a connection that drops for a moment holds Find without adding a line to the dock', () => {
  const view = mountScreen({ stage: 'idle', width: 390 });
  const find = screen.getByTestId('multiplayer-find');
  view.set({ online: false });
  expect(find).toBeDisabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.set({ online: true });
  view.advance(CONNECTION_LOSS_SETTLE_MS * 2);
  expect(find).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.set({ online: false });
  view.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(screen.getByTestId('multiplayer-offline')).toBeVisible();
});

// regression: find-dock-grows-when-the-connection-stays-lost
test('the Find bar keeps room for the offline line, so the line moves nothing when it appears', () => {
  const view = mountScreen({ stage: 'idle', width: 390 });
  const dock = view.container.querySelector('[data-component="GameLobbyDock"]');
  const reserved = () => dock?.querySelector('[data-lines="1"]');
  const room = reserved();
  expect(room).not.toBeNull();
  expect(room?.textContent).toBe('');
  view.set({ online: false });
  view.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(reserved()).toBe(room);
  expect(room?.contains(screen.getByTestId('multiplayer-offline'))).toBe(true);
  expect(screen.getByTestId('multiplayer-offline')).toHaveAttribute(
    'aria-live'
  );
});

test('Find opened without a connection says at once why it is held', () => {
  mountScreen({ stage: 'idle', width: 390, props: { online: false } });
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Connect to find an opponent.'
  );
});
