import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  SpectatedContentWaitingView,
  SpectatedPuzzlePackAttemptScreen,
} from '@product/game-puzzle-client/puzzle-pack-attempt-watch';
import type { PuzzlePackStageScreenViewProps } from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import type { WatchedContentAttempt } from '@product/game-puzzle-shared/content-trail-selection';
import { ContentGameProvider } from '@product/puzzle-draft-client/game-context';
import type { PuzzlePackPlayerProps } from '@product/puzzle-draft-client/puzzle-packs-client';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { attemptView } from '../../puzzle-fixture-views';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

const SIMPLE_CONTENT: PuzzlePacks = {
  rulesVersion: 1,
  history: 'snapshots',
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: () => ({ accepted: true, state: '0' }),
    validateState: () => ({ valid: true }),
    apply: (_def, state) => ({
      accepted: true,
      state: String(Number(state) + 1),
    }),
    complete: (_def, state) => state === '2',
  },
  statistics: (_def, state) => ({ moves: Number(state) }),
};

const WATCHED: WatchedContentAttempt = {
  game: 'pack-game',
  attemptId: 'attempt-42',
  sourceId: 'rev-1',
  packRevisionId: 'pack-1',
  positionId: 'pos-1',
  definition: 'def-1',
  state: '1',
  title: 'First push',
  difficulty: 'Easy',
  description: 'Walk up to the crate and push it onto the goal.',
  complete: false,
  packComplete: false,
  playtest: false,
  hintsUsed: 0,
  pack: { title: 'Warehouse basics', position: 1, total: 4 },
};

test('PuzzlePackStageScreenView in spectating mode shows spectator marker and hides controls', () => {
  const view: PuzzlePackStageScreenViewProps = {
    status: 'ready',
    spectating: true,
    place: { screen: 'attempt' },
    onOpen: () => undefined,
    attempt: {
      id: 'attempt-1',
      sourceId: 'rev-1',
      packRevisionId: 'pack-1',
      title: 'First push',
      difficulty: 'Easy',
      description: 'Walk up to the crate and push it onto the goal.',
    },
    pack: { title: 'Warehouse basics', position: 1, total: 4 },
    figures: [
      { key: 'moves', label: 'Moves', value: '1' },
      { key: 'pushes', label: 'Pushes', value: '0' },
    ],
    playtest: false,
    saving: false,
    changeError: null,
    complete: false,
    rulesChanged: false,
    unopenable: false,
    player: <Observation testId="player">board</Observation>,
    controls: <Observation testId="controls">Undo Redo</Observation>,
    next: <Observation testId="next">Next</Observation>,
    replay: <Observation testId="replay">Replay</Observation>,
    support: <Observation testId="support">Support</Observation>,
    onRetryChange: () => undefined,
    onReturnToLibrary: () => undefined,
  };
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 1440, height: 900 }}>
      {attemptView(view)}
    </StageProviders>
  ));

  expect(screen.getByTestId('spectator-indicator')).toBeDefined();
  expect(screen.getByTestId('content-attempt-watching').textContent).toContain(
    "You're watching"
  );
  expect(screen.getByTestId('content-attempt-watching').textContent).toContain(
    'The host leads this puzzle.'
  );
  expect(screen.getByTestId('puzzle-attempt-position').textContent).toBe(
    '1 of 4'
  );
  expect(screen.getByTestId('puzzle-attempt-status-figures').textContent).toBe(
    '1 move, 0 pushes'
  );
  expect(screen.getByTestId('player')).toBeDefined();
  expect(screen.queryByTestId('controls')).toBeNull();
  expect(screen.queryByTestId('content-open-progress')).toBeNull();
  expect(screen.queryByTestId('next')).toBeNull();
  expect(screen.queryByTestId('replay')).toBeNull();
  expect(screen.queryByTestId('support')).toBeNull();
});

test('SpectatedPuzzlePackAttemptScreen passes readOnly and updates live as host moves and solves', () => {
  function ProbePlayer(props: PuzzlePackPlayerProps) {
    return (
      <Observation testId="spectated-player">
        {`${props.state}|disabled=${String(props.disabled)}|readOnly=${String(props.readOnly === true)}`}
      </Observation>
    );
  }

  const [attempt, setAttempt] = createSignal<WatchedContentAttempt>(WATCHED);
  const catalog = createPuzzlePacksCatalog([
    { id: 'pack-game', puzzlePacks: SIMPLE_CONTENT },
  ]);

  renderWithI18n(() => (
    <StageProviders viewport={{ width: 1440, height: 900 }}>
      <ContentGameProvider
        value={{
          id: 'pack-game',
          title: 'Pack game',
          content: SIMPLE_CONTENT,
          client: {
            cues: () => [],
            Player: ProbePlayer,
            frame: { stats: { moves: () => 'Moves' }, turnStatus: () => null },
          },
          catalog,
          section: 'play',
          open: () => undefined,
          back: () => undefined,
        }}
      >
        <SpectatedPuzzlePackAttemptScreen attempt={attempt()} />
      </ContentGameProvider>
    </StageProviders>
  ));

  expect(screen.getByTestId('spectated-player').textContent).toBe(
    '1|disabled=true|readOnly=true'
  );
  expect(screen.getByTestId('puzzle-attempt-status-figures').textContent).toBe(
    '1 move'
  );

  setAttempt({ ...WATCHED, positionId: 'pos-2', state: '2', complete: true });
  flush();

  expect(screen.getByTestId('spectated-player').textContent).toBe(
    '2|disabled=true|readOnly=true'
  );
  expect(screen.getByTestId('puzzle-attempt-status-figures').textContent).toBe(
    '2 moves'
  );
  expect(screen.queryByTestId('content-open-progress')).toBeNull();
});

test('SpectatedContentWaitingView shows waiting state and never personal packs', () => {
  let watched = 0;
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
      <SpectatedContentWaitingView gameId="pack-game" section="play" />
    </TaskContext>
  ));

  expect(screen.getByTestId('content-puzzle-waiting-for-host')).toBeDefined();
  expect(screen.getByText('Waiting for the host')).toBeDefined();
  expect(
    screen.getByText("The host hasn't started a puzzle yet.")
  ).toBeDefined();
  expect(screen.queryByTestId('content-pack-continue')).toBeNull();
  expect(screen.queryByTestId('content-starter-packs')).toBeNull();

  cleanup();
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
      <SpectatedContentWaitingView
        gameId="pack-game"
        section="play"
        room={{
          title: 'Twin lanes',
          description: 'Co-op pack',
          items: [],
          selected: 0,
          solved: [],
          complete: false,
          status: '',
          disabled: false,
          occupied: true,
          seat: -1,
          vacant: 1,
          canUndo: false,
          canRestart: false,
          select: () => undefined,
          take: () => undefined,
          leave: () => undefined,
          undo: () => undefined,
          restart: () => undefined,
          Board: () => null,
        }}
        onRoom={() => {
          watched += 1;
        }}
      />
    </TaskContext>
  ));

  fireEvent.click(screen.getByRole('button', { name: 'Watch Twin lanes' }));
  expect(watched).toBe(1);
});
