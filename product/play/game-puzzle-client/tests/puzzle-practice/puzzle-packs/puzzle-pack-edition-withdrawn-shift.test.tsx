import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  ContentEditionScreenView,
  type ContentEditionSummary,
} from '@product/game-puzzle-client/puzzle-pack-edition-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const PACK: ContentEditionSummary = {
  id: '7c1e0a00-0000-4000-8000-000000000003',
  documentId: '7c1e0a00-0000-4000-8000-0000000000d3',
  kind: 'pack',
  title: 'Weekend counts',
  difficulty: '',
  description: 'Three puzzles that get harder.',
};

// regression: content-edition-withdrawn-notice-shifts-pack-body
test('a pack withdrawn while open floats its notice instead of pushing the body down', () => {
  const [available, setAvailable] = createSignal(true);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentEditionScreenView
        edition={PACK}
        available={available()}
        canEdit={false}
        body={
          <Narrative purpose="body" testId="pack-body">
            Pack standing
          </Narrative>
        }
        onEditWorkingDraft={() => undefined}
        onReturnToLibrary={() => undefined}
      />
    </TaskContext>
  ));
  expect(screen.queryByTestId('content-edition-withdrawn')).toBeNull();

  setAvailable(false);
  flush();

  const notice = screen.getByTestId('content-edition-withdrawn');
  expect(notice.closest('[data-component="ToastStack"]')).not.toBeNull();
  expect(screen.getByTestId('pack-body')).toBeTruthy();
});

test('an edition opened already withdrawn still shows its notice inline above the body', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentEditionScreenView
        edition={PACK}
        available={false}
        canEdit={false}
        body={
          <Narrative purpose="body" testId="pack-body">
            Pack standing
          </Narrative>
        }
        onEditWorkingDraft={() => undefined}
        onReturnToLibrary={() => undefined}
      />
    </TaskContext>
  ));
  const notice = screen.getByTestId('content-edition-withdrawn');
  const body = screen.getByTestId('pack-body');
  expect(notice.closest('[data-component="ToastStack"]')).toBeNull();
  expect(
    notice.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});
