import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { SignedOutNoticeBannerView } from '@product/auth-client/signed-out-notice-banner';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function banner(unshared: number) {
  const onDismiss = mock(() => {});
  const onSignIn = mock(() => {});
  renderWithI18n(() => (
    <TaskContext scope="application" viewport={{ width: 320, height: 568 }}>
      <ExampleContext subject="notifications">
        <SignedOutNoticeBannerView
          visible
          unshared={unshared}
          onDismiss={onDismiss}
          onSignIn={onSignIn}
        />
      </ExampleContext>
    </TaskContext>
  ));
  return { onDismiss, onSignIn };
}

test('a lost change leads the signed-out notice and signing in is never described as recovery', () => {
  const { onSignIn, onDismiss } = banner(3);
  const notice = screen.getByTestId(Handles.signedOutNotice);
  expect(notice).toHaveAttribute('data-unshared', 'not-kept');
  expect(notice.textContent).toMatch(/^Unsent changes were lost/);
  expect(screen.getByRole('alert')).toHaveTextContent(
    /signing in again won.t restore/i
  );
  expect(onSignIn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId(Handles.signedOutNoticeSignIn));
  expect(onSignIn).toHaveBeenCalledOnce();
  expect(onDismiss).not.toHaveBeenCalled();
});

test('an ordinary session ending offers sign-in without alarming the user about lost work', () => {
  const { onSignIn, onDismiss } = banner(0);
  const notice = screen.getByTestId(Handles.signedOutNotice);
  expect(notice).toHaveAttribute('data-unshared', 'none');
  expect(notice).toHaveTextContent('You were signed out on this device');
  expect(notice).not.toHaveTextContent(/lost|not kept|restore|unsent/i);
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onSignIn).not.toHaveBeenCalled();
  expect(onDismiss).toHaveBeenCalledOnce();
});
