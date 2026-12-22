import { afterEach, expect, test } from 'bun:test';
import { ContentPublicationControlsView } from '@libs/puzzle-publication-client-ts/content-publication-controls-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const resolved = async (): Promise<void> => undefined;

// regression: puzzle-builder-pending-notice-shifts-view-edition
test('the pending notice sits after the edition actions, so its removal moves none of them', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <ContentPublicationControlsView
          copyState={{ kind: 'pending', connection: 'online' }}
          kind="puzzle"
          validation="valid"
          validationMessage=""
          proven
          pending="online"
          published
          disabled={false}
          onValidate={resolved}
          onPublish={resolved}
          onViewPublication={() => undefined}
          onWithdraw={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const notice = screen.getByTestId('content-publication-pending');
  const view = screen.getByTestId('content-view-publication');
  const withdraw = screen.getByTestId('content-withdraw');
  // regression: published-edition-link-resizes-while-pending
  expect(view.textContent).toBe('View published edition');
  // regression: content-withdraw-moves-when-view-edition-leaves
  // the view action leaves once the lead shows it; withdraw sits before it so
  // that leaving moves nothing above or at withdraw
  expect(
    withdraw.compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  for (const action of [view, withdraw])
    expect(
      action.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
});
