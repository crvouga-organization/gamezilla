import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import { PuzzlePackStageScreenView } from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function view(
  place: 'attempt' | 'progress',
  packComplete = false,
  onReturnToLibrary = () => undefined,
  unavailable?: { unreadable: boolean; onOpenPack: () => void }
) {
  return renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <PuzzlePackStageScreenView
        status="ready"
        place={{ screen: place }}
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
        complete={!unavailable}
        packComplete={packComplete}
        rulesChanged={false}
        unopenable={unavailable !== undefined}
        unreadable={unavailable?.unreadable}
        onOpenPack={unavailable?.onOpenPack}
        player={<Observation>board</Observation>}
        controls={
          <Observation testId="controls">Undo Redo Restart</Observation>
        }
        wayOn={<Observation testId="next">Next puzzle: Lift</Observation>}
        onRetryChange={() => undefined}
        onReturnToLibrary={onReturnToLibrary}
      />
    </StageProviders>
  ));
}

test('an unreadable puzzle goes straight to its pack, while an unreadable save keeps recovery', () => {
  const onOpenPack = mock(() => undefined);
  const library = mock(() => undefined);
  view('attempt', false, library, { unreadable: false, onOpenPack });
  expect(screen.queryByRole('button', { name: 'Pack overview' })).toBeNull();
  expect(
    screen.getByText(/Open Progress to choose another saved position/)
  ).toBeDefined();
  cleanup();
  view('attempt', false, library, { unreadable: true, onOpenPack });
  expect(screen.getByText(/Your progress stays saved/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Pack overview' }));
  expect(onOpenPack).toHaveBeenCalledTimes(1);
  expect(library).not.toHaveBeenCalled();
});

test("a solved pack puzzle's way on sits in its pack card, not the command row", () => {
  view('progress');
  const panel = screen.getByTestId('puzzle-attempt-panel');
  expect(panel.contains(screen.getByTestId('next'))).toBe(true);
  cleanup();
  view('attempt');
  expect(screen.queryByTestId('next')).toBeNull();
  const dialog = screen.getByRole('dialog', { name: 'Puzzle solved' });
  expect(within(dialog).getByTestId('puzzle-solved-title').textContent).toBe(
    'Puzzle solved!'
  );
  expect(within(dialog).getByTestId('content-open-progress').textContent).toBe(
    'What next'
  );
  const barWhileOpen = document.querySelector<HTMLElement>(
    '[data-game-slot="controls"] [data-component="GameCommandBar"]'
  );
  expect(barWhileOpen?.textContent).toBe('Undo Redo RestartWhat next');
  fireEvent.click(screen.getByTestId('game-result-close'));
  const row = screen
    .getByTestId('controls')
    .closest('[data-component="GameActions"]');
  expect(row?.textContent).toBe('Undo Redo RestartWhat next');
  const bar = screen
    .getByTestId('content-open-progress')
    .closest('[data-component="GameCommandBar"]');
  expect(bar?.textContent).toBe('Undo Redo RestartWhat next');
  expect(bar?.querySelector('[data-command-part="primary"]')).toBeNull();
});

test('a completed pack celebrates and leads back to pack selection', () => {
  const onReturnToLibrary = mock(() => undefined);
  view('attempt', true, onReturnToLibrary);
  expect(screen.getByTestId('puzzle-solved-title').textContent).toBe(
    'Pack complete!'
  );
  expect(screen.getByTestId('puzzle-solved').textContent).toContain(
    'You finished every puzzle in Warehouse basics.'
  );
  expect(screen.queryByTestId('content-board-next-puzzle')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next pack' }));
  expect(onReturnToLibrary).toHaveBeenCalledTimes(1);
});
