import { afterEach, expect, test } from 'bun:test';
import { useContentAttemptChange } from '@libs/game-puzzle-client-ts/use-content-attempt-change';
import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import {
  type ContentGame,
  ContentGameProvider,
} from '@libs/puzzle-draft-client-ts/game-context';
import {
  ContentLibraryProvider,
  type ContentLibraryState,
} from '@libs/puzzle-draft-client-ts/library-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import type { GameCues } from '@pkgs/turn-game-shared-ts/game-cue';
import type { PuzzleRules } from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { PuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { flush } from 'solid-js';

function unused(): never {
  throw new Error('Unused fixture member');
}

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

const RULES: PuzzleRules = {
  validateDefinition: () => ({ valid: true }),
  initial: () => ({ accepted: true, state: 's0' }),
  validateState: () => ({ valid: true }),
  apply: (_definition, state, action) => ({
    accepted: true,
    state: `${state}>${action}`,
  }),
  complete: () => false,
};

const ATTEMPT: ContentAttempt = {
  id: 'attempt-1',
  owner_id: 'alice',
  puzzle_id: 'puzzle-1',
  source_id: 'edition-1',
  game_id: 'puzzle-game',
  mode: 'ordinary',
  pack_revision_id: null,
  current_position_id: 'pos-0',
  activity_order: 1,
  rules_version: 1,
  deleted_at: null,
  updated_at: '2026-12-21T00:00:00.000Z',
};

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});

function createFixtureGame(): ContentGame {
  const catalog: PuzzleContentCatalog = { byId: unused };
  return {
    id: 'puzzle-game',
    title: 'Puzzle game',
    content: { rules: RULES, rulesVersion: 1, history: 'snapshots' },
    client: {
      get cues(): GameCues {
        return unused();
      },
      Player: unused,
      frame: { stats: {}, turnStatus: unused },
    },
    catalog,
    section: 'play',
    open: () => undefined,
    back: () => undefined,
  };
}

function createFixtureLibrary(
  attempt: () => ContentAttempt
): ContentLibraryState {
  return {
    content: unused,
    play: () => ({
      attempts: [attempt()],
      positions: [
        {
          id: 'pos-0',
          owner_id: 'alice',
          attempt_id: 'attempt-1',
          parent_id: null,
          history: JSON.stringify({
            entries: [{ action: null, state: 's0' }],
            cursor: 0,
          }),
          conflicted: false,
          deleted_at: null,
        },
      ],
      completions: [],
    }),
    isLoading: () => false,
    isFetching: () => false,
    get pages(): ContentLibraryState['pages'] {
      return unused();
    },
  };
}

function recordingMutationClient(
  calls: { readonly action: string; readonly positionId: string }[]
): MutationClient {
  return {
    query: unused,
    drain: () => Promise.resolve(undefined),
    mutate: (_mutation, args: unknown) => {
      if (typeof args === 'object' && args !== null && 'command' in args) {
        const command = Reflect.get(args, 'command');
        const positionId = String(Reflect.get(args, 'positionId') ?? '');
        const action =
          typeof command === 'object' && command !== null
            ? String(
                Reflect.get(command, 'action') ??
                  Reflect.get(command, 'kind') ??
                  ''
              )
            : '';
        calls.push({ action, positionId });
      }
      return Promise.resolve({ ok: true, mutationId: `m-${calls.length}` });
    },
  };
}

function mountWriter(options: { readonly synchronized?: boolean } = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const calls: { readonly action: string; readonly positionId: string }[] = [];
  let nextId = 0;
  const attempt = (): ContentAttempt => ATTEMPT;
  const game = createFixtureGame();
  const library = createFixtureLibrary(attempt);
  const mutationClient = recordingMutationClient(calls);

  let writer: ReturnType<typeof useContentAttemptChange> | undefined;
  function Probe() {
    writer = useContentAttemptChange(attempt, () => 'board');
    return null;
  }

  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <IdProvider createId={() => `pos-${++nextId}`} random={() => 0.5}>
        <MutationClientContext value={mutationClient}>
          <ContentGameProvider value={game}>
            <ContentLibraryProvider value={library}>
              <Probe />
            </ContentLibraryProvider>
          </ContentGameProvider>
        </MutationClientContext>
      </IdProvider>
    </ClockProvider>
  ));
  cleanups.push(view.unmount);
  flush();

  if (writer === undefined) throw new Error('writer did not mount');

  const paintThenRun = async () => {
    screen.paint();
    clock.advance(0);
    flush();
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };

  return { writer, calls, paintThenRun, unmount: view.unmount };
}

test('puzzle moves update optimistic state at once and defer mutation writes until after paint', async () => {
  const rig = mountWriter();

  rig.writer.execute({ kind: 'play', action: 'r' });
  rig.writer.execute({ kind: 'play', action: 'd' });
  flush();

  expect(rig.writer.expected()?.history.entries.at(-1)?.state).toBe('s0>r>d');
  expect(rig.calls).toEqual([]);

  await rig.paintThenRun();

  expect(rig.calls).toEqual([
    { action: 'r', positionId: 'pos-1' },
    { action: 'd', positionId: 'pos-2' },
  ]);
});

test('leaving before paint cancels deferred puzzle attempt writes', async () => {
  const rig = mountWriter();

  rig.writer.execute({ kind: 'play', action: 'r' });
  flush();
  expect(rig.calls).toEqual([]);

  rig.unmount();
  await rig.paintThenRun();

  expect(rig.calls).toEqual([]);
});

test('puzzle moves commit at once where no frame port is synchronized with paint', async () => {
  const rig = mountWriter({ synchronized: false });

  rig.writer.execute({ kind: 'play', action: 'r' });
  flush();
  await Promise.resolve();

  expect(rig.calls).toEqual([{ action: 'r', positionId: 'pos-1' }]);
});
