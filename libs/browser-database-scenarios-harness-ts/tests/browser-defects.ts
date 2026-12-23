import { present } from '@pkgs/assert-root-shared-ts/present';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { Tampering } from '@pkgs/browser-model-harness-ts/browser';
import { bundleProductScripts } from '../src/product-scripts';
import { BROWSER_DATABASE_TARGETS, browserTarget } from '../src/targets';
import {
  asks,
  inPairs,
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

function defect(
  name: string,
  breaks: string,
  kind: 'shared-worker' | 'leader-election',
  tampering: () => Partial<Tampering>
): KnownDefect {
  const id = `browser-database/${kind}`;
  const correct = BROWSER_DATABASE_TARGETS.find((target) => target.id === id);
  return {
    name,
    breaks: `browser-database.${breaks}`,
    faulty: browserTarget(kind, { id: `${id}@${name}`, scripts, tampering }),
    correct: present(correct, id),
  };
}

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

export const RECOVERY_DEFECTS: readonly KnownDefect[] = [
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
  defect('nobody-takes-over', 'every-tab-works-again', 'shared-worker', () => ({
    toTab: whenever(asks('becomeOwner'), () => []),
  })),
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
