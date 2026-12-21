import { afterEach, describe, expect, test } from 'bun:test';
import {
  SpectatedContentAttemptScreen,
  SpectatedContentWaitingView,
} from '@libs/game-puzzle-client-ts/content-attempt-watch';
import type { PuzzlePackStageScreenViewProps } from '@libs/game-puzzle-client-ts/puzzle-pack-stage-screen-view';
import type { WatchedContentAttempt } from '@libs/game-puzzle-shared-ts/content-watch';
import { ContentGameProvider } from '@libs/puzzle-draft-client-ts/game-context';
import type { PuzzlePlayerProps } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { attemptView } from './puzzle-fixture-views';
import { StageProviders } from './puzzle-stage-providers';

afterEach(cleanup);

const SIMPLE_CONTENT: PuzzleContent = {
  rulesVersion: 1,
  history: 'snapshots',
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: () => ({ accepted: true, state: '0' }),
    validateState: () => ({ valid: true }),
    apply: (_def, state) => ({ accepted: true, state: String(Number(state) + 1) }),
    complete: (_def, state) => state === '2',
  },
  statistics: (_def, state) => ({ moves: Number(state) }),
};

const WATCHED: WatchedContentAttempt = {
  game: 'sokoban',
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

describe('content puzzle spectating views', () => {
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
      'Moves 1 · Pushes 0'
    );
    expect(screen.getByTestId('player')).toBeDefined();
    expect(screen.queryByTestId('controls')).toBeNull();
    expect(screen.queryByTestId('content-open-progress')).toBeNull();
    expect(screen.queryByTestId('next')).toBeNull();
    expect(screen.queryByTestId('replay')).toBeNull();
    expect(screen.queryByTestId('support')).toBeNull();
  });

  test('SpectatedContentAttemptScreen passes readOnly and updates live as host moves and solves', () => {
    function ProbePlayer(props: PuzzlePlayerProps) {
      return (
        <div
          data-testid="spectated-player"
          data-state={props.state}
          data-disabled={String(props.disabled)}
          data-readonly={String(props.readOnly === true)}
        >
          {props.state}
        </div>
      );
    }

    const [attempt, setAttempt] = createSignal<WatchedContentAttempt>(WATCHED);
    const catalog = createPuzzleContentCatalog([
      { id: 'sokoban', puzzleContent: SIMPLE_CONTENT },
    ]);

    renderWithI18n(() => (
      <StageProviders viewport={{ width: 1440, height: 900 }}>
        <ContentGameProvider
          value={{
            id: 'sokoban',
            title: 'Sokoban',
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
          <SpectatedContentAttemptScreen attempt={attempt()} />
        </ContentGameProvider>
      </StageProviders>
    ));

    const board = screen.getByTestId('spectated-player');
    expect(board.getAttribute('data-state')).toBe('1');
    expect(board.getAttribute('data-disabled')).toBe('true');
    expect(board.getAttribute('data-readonly')).toBe('true');
    expect(screen.getByTestId('puzzle-attempt-status-figures').textContent).toBe(
      'Moves 1'
    );

    setAttempt({ ...WATCHED, positionId: 'pos-2', state: '2', complete: true });
    flush();

    expect(
      screen.getByTestId('spectated-player').getAttribute('data-state')
    ).toBe('2');
    expect(screen.getByTestId('puzzle-attempt-status-figures').textContent).toBe(
      'Moves 2'
    );
    expect(screen.queryByTestId('content-open-progress')).toBeNull();
  });

  test('SpectatedContentWaitingView shows waiting state and never personal packs', () => {
    let watched = 0;
    renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <SpectatedContentWaitingView gameId="sokoban" section="play" />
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
          gameId="sokoban"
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
});
