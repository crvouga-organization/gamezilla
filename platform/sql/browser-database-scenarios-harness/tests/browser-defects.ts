import type { Tampering } from '@platform/browser-model-harness/browser';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  SQL_CLIENT_WEB_DEFINITION,
  SQL_CLIENT_WEB_TARGET,
} from '@platform/sql-client-harness/system';
import {
  HARNESS_DB_NAME,
  requireBroker,
  requireStore,
  type SqlClientWebState,
} from '@platform/sql-client-harness/types';
import { bundleProductScripts } from '../src/product-scripts';
import type { Breaks, Kind } from './faulty-browser';
import { faultyBrowser } from './faulty-browser';
import {
  asks,
  inPairs,
  onlyTheFirst,
  partOf,
  runsStatement,
  savesPart,
  savesWhatItSaw,
  saysChanged,
  whenever,
  withOlderAnswers,
  withStatement,
} from './tampered-messages';

const NOTHING = 'SELECT 1';
const SAVE_OF_A_STRANGER = 'INSERT INTO work (work, part) VALUES (999, 0)';

const scripts = await bundleProductScripts();

const defect = (
  name: string,
  breaks: Breaks,
  kind: Kind,
  tampering: () => Partial<Tampering>
): KnownDefect => faultyBrowser(name, breaks, kind, { scripts, tampering });

export const SAVING_DEFECTS: readonly KnownDefect[] = [
  defect(
    'says-saved-and-saves-nothing',
    'saved-work-stays',
    'leader-election',
    () => ({
      toDatabaseWorker: whenever(savesPart(0), (message) => [
        withStatement(message, NOTHING),
      ]),
    })
  ),
  defect(
    'loses-the-second-part',
    'a-transaction-is-whole-or-absent',
    'shared-worker',
    () => ({
      toDatabaseWorker: whenever(savesPart(1), (message) => [
        withStatement(message, NOTHING),
      ]),
    })
  ),
  defect(
    'keeps-what-was-given-up',
    'undone-work-leaves-nothing',
    'shared-worker',
    () => ({
      toDatabaseWorker: whenever(runsStatement('ROLLBACK'), (message) => [
        withStatement(message, 'COMMIT'),
      ]),
    })
  ),
  defect('saves-twice', 'work-happens-once', 'leader-election', () => ({
    toDatabaseWorker: whenever(savesPart(0), (message) => [message, message]),
  })),
  defect(
    'erases-the-file-before-opening-it',
    'a-readable-file-is-never-erased',
    'leader-election',
    () => ({
      toDatabaseWorker: whenever(asks('open'), (message) => [
        { ...message, id: 'nobody asked', op: 'resetStore' },
        message,
      ]),
    })
  ),
  defect('resets-nothing', 'a-reset-leaves-nothing', 'shared-worker', () => ({
    toDatabaseWorker: whenever(asks('resetStore'), (message) => [
      { ...message, op: 'close' },
    ]),
  })),
];

export const SHARING_DEFECTS: readonly KnownDefect[] = [
  defect(
    'calls-everybody-the-owner',
    'one-worker-has-the-file-open',
    'shared-worker',
    () => ({
      sharesFiles: true,
      toTab: whenever(
        (message) => partOf(message, 'result')['role'] === 'proxy',
        (message) => [{ ...message, result: { role: 'owner' } }]
      ),
    })
  ),
  defect(
    'puts-a-save-into-an-open-transaction',
    'nobody-slips-into-a-transaction',
    'shared-worker',
    () => ({
      toDatabaseWorker: whenever(savesWhatItSaw, (message) => [
        { ...withStatement(message, SAVE_OF_A_STRANGER), id: 'nobody asked' },
        message,
      ]),
    })
  ),
  defect('delivers-in-pairs', 'a-tab-keeps-its-order', 'shared-worker', () => ({
    toSharedWorker: inPairs(),
  })),
  defect(
    'answers-with-older-rows',
    'a-look-shows-what-was-saved',
    'shared-worker',
    () => ({ fromDatabaseWorker: withOlderAnswers() })
  ),
  defect(
    'forgets-who-changed-something',
    'own-changes-are-not-announced',
    'shared-worker',
    () => ({
      toSharedWorker: whenever(saysChanged, (message) => [
        { ...message, origin: 'somebody' },
      ]),
    })
  ),
  defect(
    'opens-a-file-without-a-name',
    'the-code-keeps-its-own-rules',
    'leader-election',
    () => ({
      toDatabaseWorker: whenever(asks('open'), (message) => [
        { ...message, args: { dbName: '' } },
      ]),
    })
  ),
];

function sqlOwnerDefect(
  name: string,
  breaks: string,
  onDeparture: (board: SqlClientWebState) => void
): KnownDefect {
  return {
    name,
    breaks,
    correct: SQL_CLIENT_WEB_TARGET,
    faulty: systemTarget({
      ...SQL_CLIENT_WEB_DEFINITION,
      id: `${SQL_CLIENT_WEB_TARGET.id}@${name}`,
      prepare: (run) =>
        run.read(({ board }) => {
          const broker = requireBroker(board);
          const { detachPort } = broker;
          broker.detachPort = (id) => {
            const owner = broker.getSlot(HARNESS_DB_NAME)?.ownerPortId;
            detachPort(id);
            if (id === owner) onDeparture(board);
          };
        }),
    }),
  };
}

export const RECOVERY_DEFECTS: readonly KnownDefect[] = [
  sqlOwnerDefect('skips-election', 'sql-client.owner-recovers', (board) => {
    const slot = requireBroker(board).getSlot(HARNESS_DB_NAME);
    if (slot) slot.ownerPortId = null;
  }),
  sqlOwnerDefect(
    'drops-image-with-last-tab',
    'sql-client.writes-survive-failover',
    (board) => {
      const slot = requireBroker(board).getSlot(HARNESS_DB_NAME);
      if (slot?.portIds.size === 0) requireStore(board).image = null;
    }
  ),
  sqlOwnerDefect('hands-over-an-empty-cache', 'sql-client.in-sync', (board) => {
    const slot = requireBroker(board).getSlot(HARNESS_DB_NAME);
    if (slot && slot.portIds.size > 0) requireStore(board).image = null;
  }),
  defect(
    'never-waits-between-two-tries',
    'nobody-tries-without-a-pause',
    'leader-election',
    () => ({ pauseOf: (ms) => (ms > 1_000 ? ms : 0) })
  ),
  defect(
    'swallows-an-answer',
    'every-request-is-answered',
    'shared-worker',
    () => ({
      fromDatabaseWorker: whenever(
        (message) => partOf(message, 'result')['changes'] === 1,
        () => []
      ),
    })
  ),
  defect('nobody-takes-over', 'calm-requests-succeed', 'shared-worker', () => ({
    toTab: whenever(asks('becomeOwner'), () => []),
  })),
  defect(
    'nobody-takes-over-again',
    { rule: 'every-tab-works-again', without: 'calm-requests-succeed' },
    'shared-worker',
    () => ({ toTab: onlyTheFirst(asks('becomeOwner')) })
  ),
  defect(
    'tells-nobody-of-a-change',
    'every-tab-shows-the-same',
    'leader-election',
    () => ({ betweenTabs: whenever(saysChanged, () => []) })
  ),
  defect('stops-no-timer', 'nothing-stays-behind', 'shared-worker', () => ({
    stopsTimers: false,
  })),
  defect('ends-no-worker', 'a-left-page-lets-go', 'leader-election', () => ({
    endsWorkers: false,
  })),
];
