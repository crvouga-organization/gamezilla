import { expect, mock, test } from 'bun:test';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import type { SpaceUpdate } from '@product/space-ui-client/space-types';
import { within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

const HOST = { role: 'host' } as const;

test.each([320, 768, 1440])(
  'People remains available without an Activity button at %ipx',
  (width) => {
    const { container } = renderUi(
      () => (
        <SpaceShell
          spaceName="Game night"
          {...HOST}
          onBack={mock()}
          onMembers={mock()}
          onMinimize={mock()}
          onActivity={mock()}
        >
          <p>{'Stage'}</p>
        </SpaceShell>
      ),
      { width }
    );
    const view = within(within(container).getByRole('banner'));
    expect(
      view.getByRole('button', { name: 'People in this space' })
    ).toBeDefined();
    expect(view.queryByRole('button', { name: /activity/i })).toBeNull();
  }
);

// regression: space-activity-told-covers-title
test('a live update is announced without covering the title or adding a pulse icon', () => {
  const open = mock();
  const [pill, setPill] = createSignal<SpaceUpdate | null>(null);
  const { container } = renderUi(
    () => (
      <SpaceShell
        spaceName="Game night"
        {...HOST}
        onBack={mock()}
        onMembers={mock()}
        onMinimize={mock()}
        onActivity={open}
        activity={pill()}
      >
        <p>{'Stage'}</p>
      </SpaceShell>
    ),
    { width: 390 }
  );
  const banner = within(container).getByRole('banner');
  const view = within(banner);
  expect(view.getByRole('status').textContent).toBe('');
  setPill({ id: '7:0', text: 'Bob joined', event: 'arrived' });
  flush();
  expect(view.getByRole('status').textContent).toBe('Bob joined');
  expect(view.queryByRole('button', { name: /activity/i })).toBeNull();
  expect(banner.querySelector('[data-space-row="told"]')).toBeNull();
  setPill(null);
  flush();
  expect(view.getByRole('status').textContent).toBe('');
});
