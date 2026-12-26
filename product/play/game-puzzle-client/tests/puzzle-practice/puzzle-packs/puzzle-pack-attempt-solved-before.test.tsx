import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import { PuzzlePackStageScreenView } from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function mount(complete: boolean, solvedBefore: boolean): void {
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <PuzzlePackStageScreenView
        status="ready"
        place={{ screen: 'progress' }}
        onOpen={() => undefined}
        attempt={{
          id: 'attempt-1',
          sourceId: 'revision-1',
          packRevisionId: 'pack-1',
          title: 'Two crates',
          difficulty: 'Easy',
          description: 'Push each crate onto a goal.',
        }}
        pack={{ title: 'Warehouse basics', position: 3, total: 4 }}
        playtest={false}
        saving={false}
        changeError={null}
        complete={complete}
        solvedBefore={solvedBefore}
        rulesChanged={false}
        unopenable={false}
        player={<Observation>board</Observation>}
        onRetryChange={() => undefined}
        onReturnToLibrary={() => undefined}
      />
    </StageProviders>
  ));
}

// regression: puzzle-completion-banner-under-unsolved-board
test('a restarted puzzle keeps its saved completion quietly, not the full banner', () => {
  mount(false, true);
  expect(screen.queryByTestId('content-attempt-complete')).toBeNull();
  expect(screen.getByTestId('content-attempt-solved-before').textContent).toBe(
    'Solved before. Your completion stays saved.'
  );
});

test('a solved board shows the full completion and not the quiet note', () => {
  mount(true, true);
  expect(screen.getByTestId('content-attempt-complete')).toBeTruthy();
  expect(screen.queryByTestId('content-attempt-solved-before')).toBeNull();
});
