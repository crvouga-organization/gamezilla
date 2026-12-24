import { expect, test } from 'bun:test';
import { WordTilesPuzzleStatus } from '@product/word-tiles-client/word-tiles-puzzle-status';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

// regression: word-tiles-puzzle-unavailable-missing-retry
test('the unavailable puzzle offers recovery and reports loading after retry', () => {
  render(() => {
    const [loading, setLoading] = createSignal(false);
    return (
      <TaskContext scope="content">
        <WordTilesPuzzleStatus
          target={20}
          score={null}
          complete={false}
          disabled={false}
          lexicon={
            loading()
              ? { status: 'loading' }
              : { status: 'unavailable', reason: 'offline' }
          }
          onReturnToLibrary={() => undefined}
          onRetryLexicon={() => setLoading(true)}
        />
      </TaskContext>
    );
  });
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'Retry word list' }));
  flush();
  expect(screen.getByRole('status').textContent).toContain(
    'Loading the word list'
  );
  expect(screen.queryByRole('button', { name: 'Retry word list' })).toBeNull();
});
