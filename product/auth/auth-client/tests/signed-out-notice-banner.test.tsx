import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { SignedOutNoticeBannerView } from '@product/auth-client/signed-out-notice-banner';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function banner(unshared: number | null) {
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

test('local removal never claims an edit awaiting a reply was lost on the account', () => {
  const { onSignIn, onDismiss } = banner(3);
  const notice = screen.getByTestId(Handles.signedOutNotice);
  expect(notice).toHaveAttribute('data-unshared', 'removed-locally');
  expect(notice.textContent).toMatch(
    /^Pending changes removed from this device/
  );
  expect(notice).not.toHaveTextContent(/were lost|not kept|won.t restore/i);
  expect(screen.getByRole('alert')).toHaveTextContent(
    /changes already sent may have reached your account.*sign in to check/i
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

test('an unavailable count explains the uncertainty and offers a way to check', () => {
  const { onSignIn, onDismiss } = banner(null);
  const notice = screen.getByTestId(Handles.signedOutNotice);
  expect(notice).toHaveAttribute('data-unshared', 'unknown');
  expect(notice).toHaveTextContent(/couldn.t check for unsent changes/i);
  expect(notice).toHaveTextContent(/may sync when you sign in again/i);
  expect(notice).not.toHaveTextContent(
    /were lost|nothing was lost|won.t restore/i
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    /check your latest changes/i
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(onSignIn).toHaveBeenCalledOnce();
  expect(onDismiss).not.toHaveBeenCalled();
});
