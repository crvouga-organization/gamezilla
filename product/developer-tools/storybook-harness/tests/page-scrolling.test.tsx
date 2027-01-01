import { expect, mock, test } from 'bun:test';
import { Directory, Page } from '@platform/ui-semantic-client/semantic-page';
import { Topics } from '@platform/ui-semantic-client/semantic-section';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { mustQuery, renderUi } from './render';

function touchPointer(x: number, y: number) {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'touch',
    button: 0,
    isPrimary: true,
  };
}

function pullDown(target: Element, distanceY: number): void {
  fireEvent.pointerDown(target, touchPointer(160, 100));
  for (const fraction of [0.25, 0.5, 0.75, 1]) {
    fireEvent.pointerMove(
      target,
      touchPointer(160, 100 + distanceY * fraction)
    );
  }
  fireEvent.pointerUp(target, touchPointer(160, 100 + distanceY));
}

function expectPanelScroll(args: {
  readonly body: Element;
  readonly key: string;
  readonly label: string;
}): void {
  fireEvent.click(screen.getByRole('tab', { name: args.label }));
  const scroller = mustQuery('[data-component="ScreenBodyScrollView"]');
  const panelItem = screen.getByTestId(`panel-${args.key}`);

  expect(args.body.className).not.toContain('pullRefreshHost');
  expect(scroller.className).not.toContain('pullRefreshHost');
  expect(scroller.parentElement?.getAttribute('style')).toContain(
    '--ui-flush-edge-x: 12px'
  );
  expect(scroller.parentElement?.getAttribute('style')).toContain(
    '--ui-flush-edge-b: 16px'
  );

  fireEvent.pointerDown(panelItem, touchPointer(160, 200));
  fireEvent.pointerMove(panelItem, touchPointer(160, 380));
  expect(scroller).not.toHaveAttribute('data-pull-refresh-phase');
  expect(args.body).not.toHaveAttribute('data-pull-refresh-phase');

  fireEvent.pointerUp(panelItem, touchPointer(160, 380));
}

test('Directory keeps edge padding and leaves downward drags alone in every tab', () => {
  const [tab, setTab] = createSignal<'active' | 'discover' | 'stopped'>(
    'active'
  );

  renderUi(
    () => (
      <Directory route="spaces" trail={[{ name: 'Spaces' }]}>
        <Topics
          purpose="directory"
          label="Spaces filter"
          topics={[
            { value: 'active', label: 'Active' },
            { value: 'discover', label: 'Discover' },
            { value: 'stopped', label: 'Stopped' },
          ]}
          current={tab()}
          choose={setTab}
        >
          {(current) => (
            <div data-testid={`panel-${current}`}>{`Panel ${current}`}</div>
          )}
        </Topics>
      </Directory>
    ),
    { width: 414, height: 714 }
  );

  const body = mustQuery('[data-component="CollectionBody"]');
  const tabs = screen.getByRole('tablist', { name: 'Spaces filter' });
  expect(body.className).not.toContain('pullRefreshHost');

  pullDown(tabs, 180);
  expect(body).not.toHaveAttribute('data-pull-refresh-phase');

  const expectedTabs = [
    { key: 'active', label: 'Active' },
    { key: 'discover', label: 'Discover' },
    { key: 'stopped', label: 'Stopped' },
  ] as const;
  for (const entry of expectedTabs) expectPanelScroll({ body, ...entry });
});

test('dragging page content leaves the refresh action to the button', () => {
  const refresh = mock(() => undefined);
  renderUi(
    () => (
      <Page
        purpose="settings"
        route="settings"
        trail={[{ name: 'Settings' }]}
        actions={[{ task: 'refresh', label: 'Refresh', run: refresh }]}
      >
        <div data-testid="content">Settings content</div>
      </Page>
    ),
    { width: 1024, height: 768 }
  );
  pullDown(screen.getByTestId('content'), 180);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(refresh).toHaveBeenCalledTimes(1);
});
