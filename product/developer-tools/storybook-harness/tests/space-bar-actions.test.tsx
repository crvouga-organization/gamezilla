import { expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import { fireEvent, within } from '@solidjs/testing-library';
import fc from 'fast-check';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

// regression: space-bar-actions-hidden
test.each([
  { game: 'Quoridor', width: 320, role: 'host' },
  { game: 'Pong', width: 390, role: 'guest' },
  { game: 'Quoridor', width: 1440, role: 'host' },
] as const)(
  '$game at $width keeps every tool of the $role in reach and ends with Minimize',
  ({ game, width, role }) => {
    const minimize = mock();
    const leave = mock();
    const stop = mock();
    const { container } = renderUi(
      () => (
        <SpaceShell
          spaceName="Friday game night with the whole family"
          title={game}
          onBack={mock()}
          onMembers={mock()}
          onSettings={mock()}
          onLeave={leave}
          onStop={role === 'host' ? stop : undefined}
          onMinimize={minimize}
        >
          <p>{game}</p>
        </SpaceShell>
      ),
      { width }
    );
    const bar = within(container).getByRole('banner');
    const buttons = within(bar).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Back to spaces',
      'People in this space',
      'Space settings',
      'Minimize space',
    ]);
    fireEvent.click(
      within(bar).getByRole('button', { name: 'Minimize space' })
    );
    expect(minimize).toHaveBeenCalledTimes(1);
    expect(leave).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  }
);

test('permission changes never put a destructive action in the bar, and Minimize stays last', () => {
  const press = mock();
  const [grants, setGrants] = createSignal({
    settings: false,
    leave: false,
    stop: false,
  });
  const { container } = renderUi(() => (
    <SpaceShell
      spaceName="Game night"
      onBack={press}
      onMembers={press}
      onMinimize={press}
      onSettings={grants().settings ? press : undefined}
      onLeave={grants().leave ? press : undefined}
      onStop={grants().stop ? press : undefined}
    >
      <p>{'Stage'}</p>
    </SpaceShell>
  ));
  const bar = within(within(container).getByRole('banner'));
  assertProperty(
    'space bar permissions',
    fc.property(
      fc.record({
        settings: fc.boolean(),
        leave: fc.boolean(),
        stop: fc.boolean(),
      }),
      (next) => {
        setGrants(next);
        flush();
        expect(
          bar.queryByRole('button', { name: 'Space settings' }) !== null
        ).toBe(next.settings);
        const labels = bar
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label'));
        expect(labels).not.toContain('Leave space');
        expect(labels).not.toContain('Stop space');
        expect(labels.at(-1)).toBe('Minimize space');
      }
    )
  );
});

test.each([390, 1440])(
  'at %ipx People is the same button for a host alone and in company',
  (width) => {
    const open = mock();
    const [alone, setAlone] = createSignal(true);
    const { container } = renderUi(
      () => (
        <SpaceShell
          spaceName="Game night"
          onBack={mock()}
          onMembers={open}
          presentCount={alone() ? 1 : 2}
        >
          <p>Chess</p>
        </SpaceShell>
      ),
      { width }
    );
    const bar = within(within(container).getByRole('banner'));
    const people = bar.getByRole('button', { name: 'People, 1 in this space' });
    fireEvent.click(people);
    expect(open).toHaveBeenCalledTimes(1);
    setAlone(false);
    flush();
    expect(bar.getByRole('button', { name: 'People, 2 in this space' })).toBe(
      people
    );
  }
);

test('the bar keeps the same tools while the way out is still being read', () => {
  const [ready, setReady] = createSignal(false);
  const { container } = renderUi(
    () => (
      <SpaceShell
        spaceName="Game night"
        onBack={mock()}
        onMembers={mock()}
        onMinimize={mock()}
        onStop={ready() ? mock() : undefined}
      >
        <p>Numberlink</p>
      </SpaceShell>
    ),
    { width: 390 }
  );
  const tools = () => [
    ...present(
      container.querySelector('[data-space-row="tools"]'),
      'the bar has tools'
    ).children,
  ];
  const before = tools();
  setReady(true);
  flush();
  expect(tools()).toEqual(before);
});
