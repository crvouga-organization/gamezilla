import { afterEach, expect, test } from 'bun:test';
import { ConnectionStatusIndicator } from '@product/app-root-client/app-status-story.example';
import {
  type ConnectionCause,
  resolveConnectionCause,
} from '@product/app-root-client/connection-cause';

import { Handles } from '@product/test-ids-shared/handles';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountIndicator(initial: ConnectionCause) {
  const [cause, writeCause] = createSignal<ConnectionCause>(initial);
  const setCause = (next: ConnectionCause): void => {
    writeCause(next);
    flush();
  };
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ConnectionStatusIndicator cause={cause()} />
    </TaskContext>
  ));
  const noticeText = (): string | null | undefined =>
    view.container.querySelector(
      `[data-testid="${Handles.statusConnectionMissing}"]`
    )?.textContent;
  return { ...view, setCause, noticeText };
}

test('connection loss changes only the contents of a reserved header slot', () => {
  // regression: space-connection-banner-layout-shift
  const view = mountIndicator('connected');
  const slot = view.container.querySelector(
    '[data-component="StatusIconSlot"]'
  );
  expect(slot?.classList.contains('h-8')).toBe(true);
  expect(slot?.classList.contains('w-8')).toBe(true);
  expect(slot?.classList.contains('shrink-0')).toBe(true);
  expect(slot?.children.length).toBe(0);
  view.setCause('deviceOffline');
  expect(
    view.container.querySelector('[data-component="StatusIconSlot"]')
  ).toBe(slot);
  expect(view.noticeText()).toContain('On this device');
  expect(view.container.querySelector('[role="alert"]')).toBeNull();
  expect(view.container.querySelector('[data-component="Notice"]')).toBeNull();
  view.setCause('connected');
  expect(
    view.container.querySelector('[data-component="StatusIconSlot"]')
  ).toBe(slot);
  expect(slot?.children.length).toBe(0);
});

test('local play stays quiet through a network loss, outage and retry', () => {
  const view = mountIndicator('deviceOffline');
  for (const cause of ['deviceOffline', 'unreachable', 'checking'] as const) {
    view.setCause(cause);
    expect(view.noticeText()).toBe(
      'On this device. Changes sync when connected.'
    );
    expect(view.container.querySelector('[role="alert"]')).toBeNull();
  }
});

test('the cause separates the work-offline choice, the device and the product', () => {
  const base = {
    workingOffline: false,
    deviceOnline: true,
    origin: 'available',
    syncLive: false,
  } as const;
  expect(resolveConnectionCause(base)).toBe('connected');
  expect(resolveConnectionCause({ ...base, workingOffline: true })).toBe(
    'workingOffline'
  );
  expect(
    resolveConnectionCause({
      ...base,
      deviceOnline: false,
      origin: 'unavailable',
    })
  ).toBe('deviceOffline');
  expect(resolveConnectionCause({ ...base, origin: 'unavailable' })).toBe(
    'unreachable'
  );
  expect(resolveConnectionCause({ ...base, origin: 'probing' })).toBe(
    'checking'
  );
  expect(
    resolveConnectionCause({ ...base, origin: 'unavailable', syncLive: true })
  ).toBe('connected');
});
