import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup } from '@solidjs/testing-library';
import { ClientEventsScreenView } from '../src/client-events-screen-view';

afterEach(cleanup);

test.each([true, false])(
  'the unavailable events inspector leaves via history or Settings (history available: %s)',
  (hasHistory) => {
    const router = {
      back: mock(),
      push: mock(),
      replace: mock(),
      canGoBack: () => hasHistory,
    };
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width: 390, height: 844 }} destination={router}>
        <ClientEventsScreenView />
      </TaskContext>
    ));
    expect(view.getByText(/embedded product harness/)).toBeVisible();
    view.getByRole('button', { name: 'Go back' }).click();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(hasHistory ? 1 : 0);
    if (hasHistory) expect(router.replace).not.toHaveBeenCalled();
    else expect(router.replace).toHaveBeenCalledWith('/more');
  }
);
