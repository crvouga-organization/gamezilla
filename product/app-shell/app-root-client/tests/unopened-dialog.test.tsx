import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { UnopenedDialog } from '@product/app-env-client/refused-change-notice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountUnopened() {
  const [visible, setVisible] = createSignal(true);
  const heard: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <UnopenedDialog
        visible={visible()}
        onClose={() => {
          heard.push('close');
          setVisible(false);
        }}
        onRetry={() => heard.push('retry')}
      />
    </TaskContext>
  ));
  flush();
  return {
    heard,
    show: (next: boolean) => {
      setVisible(next);
      flush();
    },
  };
}

test('a dialog that did not arrive says why and offers another try', () => {
  const { heard } = mountUnopened();
  expect(screen.getByRole('region', { name: 'Alerts' })).toHaveTextContent(
    'Couldn’t open this. Check your connection and try again.'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(heard).toEqual(['retry']);
});

test('closing the notice closes the dialog', () => {
  const { heard } = mountUnopened();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  flush();
  expect(heard).toEqual(['close']);
});

test('opening the dialog again asks for it again', () => {
  const { heard, show } = mountUnopened();
  show(false);
  expect(heard).toEqual([]);
  show(true);
  expect(heard).toEqual(['retry']);
});
