import { afterEach, expect, test } from 'bun:test';
import { Handles } from '@product/test-ids-shared/handles';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

// regression: account-only-sign-in-tag-top-aligned
test('the only sign-in tag has its own box, which the row centres', () => {
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <Credential
        method="google"
        name="Google"
        testId={Handles.accountSignInMethod('google')}
        change={{
          state: 'required',
          testId: Handles.accountUnlinkProvider('google'),
        }}
      />{' '}
    </TaskContext>
  ));
  const tag = container.querySelector(
    `[data-testid="${Handles.accountUnlinkProvider('google')}"]`
  );
  expect(tag?.getAttribute('data-component')).toBe('Badge');
  const box = tag?.parentElement;
  expect(box?.getAttribute('data-component')).toBe('StackVertical');
  expect(box?.className).toContain('justify-center');
});
