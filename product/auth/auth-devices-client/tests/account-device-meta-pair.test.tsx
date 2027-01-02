import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
// regression: isolated-auth-component-entrypoint
import { AccountDeviceMetaPair } from '@product/auth-devices-client/account-device-meta-pair';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

test('a device meta pair caps its value without an invalid inline max-width', () => {
  // regression: account-device-meta-max-width-unit
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <AccountDeviceMetaPair
        label="Last seen"
        valueAtom={
          <Observation testId="meta-value">{'2026-10-21 09:41'}</Observation>
        }
      />
    </TaskContext>
  ));
  for (const node of container.querySelectorAll('[style]')) {
    const style = node.getAttribute('style') ?? '';
    expect(style).not.toContain('%px');
    expect(style).not.toContain('max-width');
  }
  const value = container.querySelector('[data-testid="meta-value"]');
  expect(value).not.toBeNull();
  const capped = value?.closest('.max-w-3\\/5');
  expect(capped).not.toBeNull();
  expect(capped?.textContent).toContain('2026-10-21 09:41');
});
