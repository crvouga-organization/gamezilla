import { describe, expect, test } from 'bun:test';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { explainedError } from '@pkgs/ui-root-client-ts/mutation-outcome-unknown-error';
import { useMutationButton } from '@pkgs/ui-root-client-ts/use-mutation-button';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { renderUi } from './render';

function JoinButton(props: { operation: () => Promise<void> }): JSX.Element {
  const join = useMutationButton({
    operation: () => props.operation(),
    labels: { idle: 'Join', error: 'Join failed' },
  });
  return <Button {...join.buttonProps} />;
}

describe('what a failure toast says', () => {
  test('a failure with a reason still says what failed, then why', async () => {
    renderUi(() => (
      <JoinButton
        operation={() => Promise.reject(explainedError('The space is full.'))}
      />
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    await screen.findByText('Join failed');
    expect(screen.getByTestId('toast-reason')).toHaveTextContent(
      'The space is full.'
    );
  });

  test('an error nobody wrote for the person is never shown', async () => {
    renderUi(() => (
      <JoinButton operation={() => Promise.reject(new Error('ECONNRESET'))} />
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    await screen.findByText('Join failed');
    expect(screen.queryByTestId('toast-reason')).toBeNull();
    expect(screen.queryByText('ECONNRESET')).toBeNull();
  });
});
