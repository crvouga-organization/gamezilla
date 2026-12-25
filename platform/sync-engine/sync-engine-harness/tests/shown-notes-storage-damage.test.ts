import { describe, expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { AbstractState } from '@platform/sync-engine-harness/abstract-state';
import {
  rememberShown,
  type ShownBefore,
  textTakenBack,
} from '@platform/sync-engine-harness/shown-notes';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';
import type { LedgerWrite } from '@platform/sync-engine-harness/write-ledger';

const WRITE: LedgerWrite = {
  clientId: 'c1',
  mutationId: 'm-1',
  noteId: 'shared-2',
  piece: '<c1#3>',
  refusable: false,
};

const DECIDED_STATE: AbstractState = {
  pending: new Map(),
  verdicts: new Map([[WRITE.mutationId, 'applied']]),
  effects: new Map([[WRITE.mutationId, 1]]),
};

const CORRUPT_QUEUED_ARGS_REBASE_SCENARIO: Scenario = {
  target: 'services/sync',
  fidelity: 'in-process',
  seed: 1891964762,
  input: {
    atAppPace: true,
    bufferOutboundLive: false,
    clientCount: 2,
    liveResendOnReconnect: true,
    rowImageFanout: false,
  },
  network: null,
  steps: [
    { action: 'elapse', args: [2919] },
    { action: 'write', args: [{ by: 'c0', note: 2, refused: false }] },
    { action: 'tamperLocalStorage', args: ['c1', 'flipDomainRow'] },
    { action: 'crash', args: ['c0'] },
    { action: 'clearLocalData', args: ['c1'] },
    {
      action: 'together',
      args: [
        [
          { action: 'write', args: [{ by: 'c1', note: 0, refused: true }] },
          { action: 'write', args: [{ by: 'c1', note: 2, refused: false }] },
          { action: 'write', args: [{ by: 'c1', note: 2, refused: false }] },
          { action: 'write', args: [{ by: 'c1', note: 0, refused: false }] },
        ],
      ],
    },
    { action: 'tamperLocalStorage', args: ['c1', 'corruptQueuedArgs'] },
  ],
  decisions: {
    schedule: {
      rest: 'first',
      picks: [
        { at: 35, index: 1 },
        { at: 36, index: 1 },
        { at: 37, index: 1 },
        { at: 38, index: 1 },
        { at: 48, index: 1 },
        { at: 49, index: 1 },
        { at: 53, index: 2 },
        { at: 54, index: 1 },
        { at: 55, index: 2 },
        { at: 56, index: 1 },
        { at: 57, index: 1 },
        { at: 58, index: 1 },
        { at: 62, index: 2 },
        { at: 63, index: 1 },
        { at: 70, index: 2 },
        { at: 71, index: 1 },
        { at: 78, index: 2 },
        { at: 79, index: 1 },
        { at: 92, index: 1 },
        { at: 93, index: 1 },
        { at: 94, index: 1 },
        { at: 95, index: 1 },
        { at: 96, index: 1 },
        { at: 99, index: 1 },
        { at: 100, index: 1 },
        { at: 101, index: 3 },
        { at: 102, index: 2 },
        { at: 103, index: 2 },
        { at: 105, index: 3 },
        { at: 107, index: 1 },
        { at: 108, index: 2 },
      ],
    },
    network: { rest: 'reliable', picks: [] },
  },
};

describe('sync.shown-text-never-goes-back storage damage scoping', () => {
  test('excuses a write whose queued args were corrupted on that storage, without excusing other devices', () => {
    const c0Storage = { id: 'c0-db' };
    const c1Storage = { id: 'c1-db' };
    const storages = new Map<string, object>([
      ['c0', c0Storage],
      ['c1', c1Storage],
    ]);
    const before: ShownBefore = new Map();
    const excused = (storage: object | undefined, mutationId: string) =>
      storage === c1Storage && mutationId === WRITE.mutationId;

    rememberShown(before, {
      shown: new Map([
        ['c0', new Map([['shared-2', '<c0#1><c1#3>']])],
        ['c1', new Map([['shared-2', '<c0#1><c1#3>']])],
      ]),
      storageOf: (device) => storages.get(device),
      state: DECIDED_STATE,
      writes: [WRITE],
    });

    expect(
      textTakenBack(before, {
        shown: new Map([
          ['c0', new Map([['shared-2', '<c0#1><c1#3>']])],
          ['c1', new Map([['shared-2', '<c0#1>']])],
        ]),
        storageOf: (device) => storages.get(device),
        state: DECIDED_STATE,
        writes: [WRITE],
        excused,
      })
    ).toBeNull();

    expect(
      textTakenBack(before, {
        shown: new Map([
          ['c0', new Map([['shared-2', '<c0#1>']])],
          ['c1', new Map([['shared-2', '<c0#1>']])],
        ]),
        storageOf: (device) => storages.get(device),
        state: DECIDED_STATE,
        writes: [WRITE],
        excused,
      })
    ).toBe('c0 shows shared-2 as "<c0#1>" and showed <c1#3> before');
  });

  test('corrupting queued args during an in-flight upload and snapshot rebase holds every invariant', async () => {
    const outcome = await replayScenario(
      SYNC_TARGET,
      CORRUPT_QUEUED_ARGS_REBASE_SCENARIO,
      null
    );
    expect(outcome.failure).toBeNull();
  });
});
