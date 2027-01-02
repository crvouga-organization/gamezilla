import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { useSwipeDismiss } from '@platform/ui-client/presence';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { preloadSwipeDismiss } from '../src/swipe-dismiss';

// The swipe engine loads after first paint; these tests swipe at once.
beforeAll(preloadSwipeDismiss);

afterEach(() => {
  cleanup();
  mock.restore();
});

test('a rejected swipe releases move listeners before the touch ends', () => {
  const onDismiss = mock();
  function Harness() {
    const swipe = useSwipeDismiss({ directions: () => ['right'], onDismiss });
    return <div ref={swipe.ref} data-testid="host" />;
  }
  const host = render(() => <Harness />).getByTestId('host');
  const added = spyOn(document, 'addEventListener');
  const removed = spyOn(document, 'removeEventListener');
  const start = { pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 0 };
  fireEvent.pointerDown(host, start);
  fireEvent.pointerMove(host, { ...start, clientY: 40 });
  for (const event of ['pointermove', 'touchmove']) {
    const listener = added.mock.calls.find(([type]) => type === event)?.[1];
    expect(listener).toBeDefined();
    expect(removed).toHaveBeenCalledWith(event, listener);
  }
  const second = { ...start, pointerId: 2 };
  fireEvent.pointerDown(host, second);
  fireEvent.pointerMove(host, { ...second, clientX: 200 });
  fireEvent.pointerUp(host, second);
  fireEvent.pointerMove(host, { ...start, clientX: 200 });
  fireEvent.pointerUp(host, start);
  expect(onDismiss).not.toHaveBeenCalled();
  fireEvent.pointerDown(host, start);
  fireEvent.pointerMove(host, { ...start, clientX: 200 });
  fireEvent.pointerUp(host, start);
  expect(onDismiss).toHaveBeenCalledTimes(1);
});
