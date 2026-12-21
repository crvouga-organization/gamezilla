import { expect, mock, test } from 'bun:test';
import { ScreenRefreshProvider } from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { Directory } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Topics } from '@pkgs/ui-semantic-client-ts/semantic-section';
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

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function expectTabPanelOwnsPull(args: {
  readonly body: Element;
  readonly key: string;
  readonly label: string;
  readonly ambient: ReturnType<typeof mock>;
  readonly expectedCalls: number;
  readonly clock: { readonly advance: (ms: number) => void };
}): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: args.label }));
  const scroller = mustQuery('[data-component="ScreenBodyScrollView"]');
  const panelItem = screen.getByTestId(`panel-${args.key}`);

  expect(args.body.className).not.toContain('pullRefreshHost');
  expect(scroller.className).toContain('pullRefreshHost');
  expect(scroller.parentElement?.getAttribute('style')).toContain(
    '--ui-flush-edge-x: 16px'
  );
  expect(scroller.parentElement?.getAttribute('style')).toContain(
    '--ui-flush-edge-b: 16px'
  );

  fireEvent.pointerDown(panelItem, touchPointer(160, 200));
  fireEvent.pointerMove(panelItem, touchPointer(160, 380));
  expect(scroller).toHaveAttribute('data-pull-refresh-phase', 'pulling');
  expect(args.body).not.toHaveAttribute('data-pull-refresh-phase');
  const indicator = mustQuery('[data-component="PullToRefreshIndicator"]');
  expect(scroller.contains(indicator)).toBe(true);

  fireEvent.pointerUp(panelItem, touchPointer(160, 380));
  expect(args.ambient).toHaveBeenCalledTimes(args.expectedCalls);
  args.clock.advance(1100);
  await flushMicrotasks();
}

test('Semantic Directory delegates pull-to-refresh and flush edge padding into each Topics tab panel', async () => {
  const ambient = mock(() => Promise.resolve());
  const [tab, setTab] = createSignal<'active' | 'discover' | 'stopped'>(
    'active'
  );

  const { clock } = renderUi(
    () => (
      <ScreenRefreshProvider value={ambient}>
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
      </ScreenRefreshProvider>
    ),
    { width: 414, height: 714 }
  );

  const body = mustQuery('[data-component="CollectionBody"]');
  const tabs = screen.getByRole('tablist', { name: 'Spaces filter' });
  expect(body.className).not.toContain('pullRefreshHost');

  pullDown(tabs, 180);
  expect(body).not.toHaveAttribute('data-pull-refresh-phase');
  expect(ambient).not.toHaveBeenCalled();

  const expectedTabs = [
    { key: 'active', label: 'Active' },
    { key: 'discover', label: 'Discover' },
    { key: 'stopped', label: 'Stopped' },
  ] as const;
  for (const [index, entry] of expectedTabs.entries()) {
    await expectTabPanelOwnsPull({
      body,
      key: entry.key,
      label: entry.label,
      ambient,
      expectedCalls: index + 1,
      clock,
    });
  }
});
