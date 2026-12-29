import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import {
  type AttemptLibrary,
  readAttemptLibrary,
} from '@product/game-puzzle-shared/attempt-library';
import {
  type AttemptHistory,
  decodeAttemptHistory,
} from '@product/game-puzzle-shared/attempt-types';
import { fireEvent, within } from '@solidjs/testing-library';
import { contentClient, sendContentMutation } from './content-actions';
import { playOnDevice } from './content-game-reads';
import { openLibraryEntry } from './content-screen-places';
import { contentWait, waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';
import { mountContentExample } from './mount-content-example';
import {
  connectContentDevice,
  disconnectContentDevice,
} from './offline-actions';
import { refusePositionSave } from './refuse-position-save';

const DEVICE = 'bob:tablet';

export type PositionExample = {
  readonly definition: string;
  readonly initial: string;
  readonly action: string;
  readonly state: string;
  readonly control: string;
  readonly play: (
    s: ContentHarness,
    view: Awaited<ReturnType<typeof mountContentExample>>
  ) => void | Promise<void>;
};

type Playtest = {
  readonly attemptId: string;
  readonly draftId: string;
  readonly positionId: string;
};

async function freshPlaytest(s: ContentHarness): Promise<Playtest> {
  const { createId } = s.session.ports;
  const documentId = createId();
  const draftId = createId();
  const attemptId = createId();
  const positionId = createId();
  const created = await sendContentMutation(s, DEVICE, 'createPuzzleContent', {
    documentId,
    draftId,
    gameId: s.game.id,
    kind: 'puzzle',
    body: {
      title: 'Offline practice',
      description: '',
      difficulty: '',
      definition: s.game.positionExample.definition,
    },
  });
  if (
    !created ||
    !(await sendContentMutation(s, DEVICE, 'startPuzzlePlaytest', {
      documentId,
      draftId,
      attemptId,
      positionId,
    }))
  )
    throw new Error('Could not start the position save example');
  return { attemptId, draftId, positionId };
}

function readPlaytest(
  library: AttemptLibrary,
  { attemptId, positionId }: Playtest
) {
  const attempt = library.attempts.find((a) => a.id === attemptId);
  const positions = library.positions.filter((p) => p.attempt_id === attemptId);
  const head = positions.find((p) => p.id === attempt?.current_position_id);
  const first = positions.find(
    (p) => p.id === positionId && p.parent_id === null
  );
  return {
    source: attempt?.source_id,
    count: positions.length,
    id: head?.id,
    parent: head?.parent_id,
    initial: decodeAttemptHistory(first?.history ?? '')?.entries[0]?.state,
    history: decodeAttemptHistory(head?.history ?? ''),
  };
}

export type RetriedPosition = {
  readonly playtest: Playtest;
  readonly pending: number;
  readonly refused: ReturnType<typeof readPlaytest>;
  readonly offline: ReturnType<typeof readPlaytest>;
};

export function canRetryPosition(s: ContentHarness): boolean {
  return (
    s.retriedPosition === null && !s.offline.has(DEVICE) && s.screens.size === 0
  );
}

export const retryFailedPositionOffline = defineAction({
  name: 'retryFailedPositionOffline',
  enabled: canRetryPosition,
  act: async (s: ContentHarness) => {
    const playtest = await freshPlaytest(s);
    const view = await mountContentExample(s, DEVICE);
    const wait = contentWait(s);
    const { control, play } = s.game.positionExample;
    try {
      await openLibraryEntry(
        wait,
        view,
        `content-attempt-${playtest.attemptId}`
      );
      await wait(() => view.queryByTestId(control) !== null);
      const alerts = within(document.body);
      const restore = await refusePositionSave(contentClient(s, DEVICE).db);
      try {
        await play(s, view);
        await wait(
          () => alerts.queryByTestId('content-retry-position') !== null
        );
      } finally {
        await restore();
      }
      const refused = readPlaytest(await playOnDevice(s, DEVICE), playtest);
      disconnectContentDevice(s, DEVICE);
      s.lastResult.delete(DEVICE);
      fireEvent.click(alerts.getByTestId('content-retry-position'));
      await wait(
        () =>
          s.lastResult.get(DEVICE)?.ok === true &&
          view.queryByTestId('content-position-save-status')?.textContent ===
            'Progress saved on this device.'
      );
      const offline = readPlaytest(await playOnDevice(s, DEVICE), playtest);
      const pending = await contentClient(
        s,
        DEVICE
      ).engine.pendingMutationCount();
      s.retriedPosition = { playtest, refused, offline, pending };
    } finally {
      view.unmount();
    }
  },
});

export async function settlePositionSave(s: ContentHarness): Promise<void> {
  if (s.retriedPosition === null) return;
  if (s.offline.has(DEVICE)) await connectContentDevice(s, DEVICE);
  const { engine } = contentClient(s, DEVICE);
  await engine.shareWaitingChanges?.();
  await waitForContent(
    s,
    async () => (await engine.pendingMutationCount()) === 0
  );
}

function keptOneMove(
  history: AttemptHistory | null,
  { initial, action, state }: PositionExample
): boolean {
  return (
    history?.cursor === 1 &&
    (history.hintsUsed ?? 0) === 0 &&
    history.entries.length === 2 &&
    history.entries[0]?.action === null &&
    history.entries[0].state === initial &&
    history.entries[1]?.action === action &&
    history.entries[1].state === state
  );
}

export const RECOVERED_POSITION: SystemInvariant<ContentHarness> = {
  id: 'puzzle.retried-position-survives-recovery',
  contract:
    'A refused save leaves the previous position intact. Retrying offline keeps the requested move exactly once on both device and server after reconnection.',
  basis:
    'product/puzzles/specs/offline-work.feature and product/games/sokoban/specs/starter-pack.feature',
  evidence:
    'the requested move and expected board, the previous and offline positions, and the recovered device and server records',
  scope: 'one fresh playtest retried after a local storage failure',
  domain: 'recovery',
  guarantee: 'recovery',
  timing: 'settled',
  needs: [],
  severity: 'critical',
  trust: 'proven',
  check: async ({ surface: s }) => {
    if (s.retriedPosition === null) return;
    const { playtest, refused, offline, pending } = s.retriedPosition;
    const { initial, action, state } = s.game.positionExample;
    const device = readPlaytest(await playOnDevice(s, DEVICE), playtest);
    const server = readPlaytest(
      await readAttemptLibrary(s.server.db),
      playtest
    );
    const restored = [offline, device, server].every(
      (record) =>
        record.source === playtest.draftId &&
        record.count === 2 &&
        record.initial === initial &&
        record.parent === playtest.positionId &&
        record.id === offline.id &&
        keptOneMove(record.history, s.game.positionExample)
    );
    if (
      pending === 0 ||
      refused.source !== playtest.draftId ||
      refused.count !== 1 ||
      refused.id !== playtest.positionId ||
      refused.history?.cursor !== 0 ||
      refused.history.entries.length !== 1 ||
      refused.history.entries[0]?.state !== initial ||
      !restored
    )
      throw new BrokenContract(
        'Retry did not preserve the requested position exactly once',
        JSON.stringify({
          playtest,
          pending,
          initial,
          action,
          state,
          refused,
          offline,
          device,
          server,
        })
      );
  },
};
