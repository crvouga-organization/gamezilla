import { expect, mock, test } from 'bun:test';
import { SpaceLauncher } from '@platform/space-ui-client/space-launcher';
import { SpaceSessionStatusProvider } from '@platform/space-ui-client/space-shell';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';
import { HOST_CAN } from './space-test-fixtures';

test('host heading never tells the host to pick a 2-player game and shows active vs idle people', () => {
  const onMembers = mock();
  const [paused, setPaused] = createSignal(false);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={paused()}
      paused={paused()}
    >
      <SpaceLauncher
        can={HOST_CAN}
        hostName="bob"
        present={2}
        people={[
          { id: 'bob', name: 'bob', host: true, you: true, active: true },
          { id: 'ana', name: 'ana', active: false },
        ]}
        onMembers={onMembers}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
      />
    </SpaceSessionStatusProvider>
  ));

  expect(screen.getByRole('heading', { name: 'Pick a game' })).toBeDefined();
  expect(container.textContent).not.toMatch(/Pick a game for \d+ players/);

  const region = screen.getByRole('region', { name: 'In this space' });
  expect(
    region.querySelector('[data-member="bob"]')?.getAttribute('data-activity')
  ).toBe('active');
  expect(region.querySelector('[data-member="bob"]')?.textContent).toContain(
    'You'
  );
  expect(region.querySelector('[data-member="bob"]')?.textContent).toContain(
    'Active'
  );
  expect(
    region.querySelector('[data-member="ana"]')?.getAttribute('data-activity')
  ).toBe('idle');
  expect(region.querySelector('[data-member="ana"]')?.textContent).toContain(
    'ana'
  );
  expect(region.querySelector('[data-member="ana"]')?.textContent).toContain(
    'Idle'
  );

  fireEvent.click(screen.getByRole('button', { name: /In this space/ }));
  expect(onMembers).toHaveBeenCalledTimes(1);

  setPaused(true);
  flush();
  expect(screen.queryByRole('region', { name: 'In this space' })).toBeNull();
});

test('presence strip caps visible chips and summarizes overflow', () => {
  renderUi(() => (
    <SpaceLauncher
      can={HOST_CAN}
      hostName="bob"
      present={8}
      people={[
        { id: 'p1', name: 'p1', host: true, you: true, active: true },
        { id: 'p2', name: 'p2', active: true },
        { id: 'p3', name: 'p3', active: false },
        { id: 'p4', name: 'p4', active: true },
        { id: 'p5', name: 'p5', active: true },
        { id: 'p6', name: 'p6', active: true },
        { id: 'p7', name: 'p7', active: true },
        { id: 'p8', name: 'p8', active: false },
      ]}
      games={[
        { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
      ]}
    />
  ));

  const region = screen.getByRole('region', { name: 'In this space' });
  expect(region.querySelectorAll('[data-member]')).toHaveLength(6);
  expect(region.textContent).toContain('+2 more');
});
