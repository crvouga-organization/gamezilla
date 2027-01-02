import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { PuzzlePackStageScreenViewProps } from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { attemptView } from '../../puzzle-fixture-views';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function mount(overrides: Partial<PuzzlePackStageScreenViewProps> = {}): void {
  const initialState: PuzzlePackStageScreenViewProps = {
    status: 'ready',
    place: { screen: 'attempt' },
    onOpen: () => undefined,
    attempt: {
      id: 'attempt-1',
      sourceId: 'revision-1',
      packRevisionId: 'pack-1',
      title: 'Two crates',
      difficulty: 'Easy',
      description: 'Push each of the two crates onto its own goal.',
    },
    pack: { title: 'Warehouse basics', position: 3, total: 4 },
    playtest: false,
    saving: false,
    changeError: null,
    complete: false,
    rulesChanged: false,
    unopenable: false,
    get player() {
      return <Observation testId="player">board</Observation>;
    },
    get controls() {
      return <Observation testId="controls">Undo Redo Restart</Observation>;
    },
    onRetryChange: () => undefined,
    onReturnToLibrary: () => undefined,
  };
  const state = mergeProps(initialState, overrides);
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      {attemptView(state)}
    </StageProviders>
  ));
}

// regression: companion appears only after solving
test('the companion is present before and after solving, whatever the cue', () => {
  mount();
  expect(screen.getByText('Companion')).toBeVisible();
  expect(
    screen.getByText('Try a move. You can undo it or restart at any time.')
  ).toBeVisible();
  cleanup();
  mount({
    prompt: {
      scope: 'pack',
      key: 'observing-1',
      query: { concept: 'observing' },
    },
  });
  expect(screen.getByText('Companion')).toBeVisible();
  cleanup();
  mount({ complete: true });
  expect(screen.getAllByText('Companion').length).toBeGreaterThanOrEqual(2);
  expect(
    screen.getByText('Puzzle solved! Review the board or keep going.')
  ).toBeVisible();
});
