import type { Edit } from '@platform/browser-model-harness/edited-source';
import { edited } from '@platform/browser-model-harness/edited-source';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { bundleProductScripts } from '../src/product-scripts';
import type { Breaks, Kind } from './faulty-browser';
import { faultyBrowser } from './faulty-browser';

const CLIENT = 'sql-client-sqlite-web-client/src';
const TRANSACTION = `${CLIENT}/web-sql-transaction.ts`;
const MAIL = `${CLIENT}/owner-mail.ts`;
const NEXT_OWNER = 'sql-client-sqlite-web-shared/src/next-owner.ts';
const HEALTH = 'sql-client-sqlite-shared/src/transaction-health.ts';

async function changed(
  name: string,
  breaks: Breaks,
  kind: Kind,
  edit: Edit
): Promise<KnownDefect> {
  const scripts = await bundleProductScripts([edited(edit)]);
  return faultyBrowser(name, breaks, kind, { scripts });
}

export const HAND_OVER_DEFECTS: readonly KnownDefect[] = await Promise.all([
  changed(
    'gives-up-a-change-with-its-owner',
    'calm-requests-succeed',
    'leader-election',
    {
      file: TRANSACTION,
      find: 'if (!attempt.isOwnerLost) throw error;',
      replace: 'throw error;',
    }
  ),
  changed(
    'repeats-a-change-that-may-be-saved',
    'work-happens-once',
    'leader-election',
    {
      file: TRANSACTION,
      find: 'attempt.mayGoAgain = () => false;',
      replace: 'attempt.mayGoAgain = () => true;',
    }
  ),
  changed(
    'gives-up-a-commit-that-nobody-touched',
    'calm-requests-succeed',
    'leader-election',
    {
      file: TRANSACTION,
      find: 'attempt.mayGoAgain = takeBack;',
      replace: 'attempt.mayGoAgain = () => false;',
    }
  ),
  changed(
    'does-not-wait-for-the-last-letter',
    'calm-requests-succeed',
    'shared-worker',
    {
      file: 'sql-client-sqlite-web-shared/src/broker-core.ts',
      find: 'if (!isGoodbyeMissed) {',
      replace: 'if (portId.length > 0) {',
    }
  ),
  changed(
    'does-not-wait-for-the-goodbye-to-a-commit',
    'calm-requests-succeed',
    'shared-worker',
    {
      file: NEXT_OWNER,
      find: "if (op === 'commitTx') return true;",
      replace: '',
    }
  ),
  changed(
    'announces-nothing-that-was-begun-for-a-closed-tab',
    'every-tab-shows-the-same',
    'shared-worker',
    {
      file: 'sql-client-sqlite-web-shared/src/broker-core.ts',
      find: 'unsettled.length > 0 || !saidGoodbye',
      replace: '!saidGoodbye',
    }
  ),
  changed(
    'takes-a-late-answer-for-that-of-the-next-tab',
    'calm-requests-succeed',
    'shared-worker',
    {
      file: 'sql-client-sqlite-web-shared/src/broker-tx-tracker.ts',
      find: 'if (orphaned?.ownerPortId !== ownerPortId) return false;',
      replace: 'if (orphaned === undefined) return false;',
    }
  ),
  changed(
    'does-not-wait-for-a-goodbye-that-was-overtaken',
    'calm-requests-succeed',
    'leader-election',
    {
      file: MAIL,
      find: 'if (!post.needsGoodbyeOf(name)) {',
      replace: 'if (name.length > 0) {',
    }
  ),
  changed(
    'keeps-the-transaction-of-a-closed-tab',
    'calm-requests-succeed',
    'leader-election',
    {
      file: `${CLIENT}/guest-watch.ts`,
      find: 'if (signal.aborted) return;',
      replace: 'return;',
    }
  ),
  changed(
    'forgets-what-nobody-touched',
    'calm-requests-succeed',
    'shared-worker',
    {
      file: NEXT_OWNER,
      find: 'return wasUntouched || LEAVES_NO_TRACE.has(op);',
      replace: 'return LEAVES_NO_TRACE.has(op);',
    }
  ),
  changed(
    'calls-everything-begun',
    'calm-requests-succeed',
    'leader-election',
    {
      file: `${CLIENT}/guest-requests.ts`,
      find: "{ isBegun: request.op !== 'run' }",
      replace: '{ isBegun: true }',
    }
  ),
  changed('repeats-what-was-begun', 'work-happens-once', 'shared-worker', {
    file: NEXT_OWNER,
    find: 'return wasUntouched || LEAVES_NO_TRACE.has(op);',
    replace: 'return true;',
  }),
]);

export const TRANSACTION_DEFECTS: readonly KnownDefect[] = await Promise.all([
  changed(
    'stays-failed-after-going-back',
    'calm-requests-succeed',
    'shared-worker',
    {
      file: HEALTH,
      find: 'if (GOES_BACK.test(statement)) failure = null;',
      replace: '',
    }
  ),
  changed(
    'goes-on-after-a-failed-statement',
    {
      rule: 'a-transaction-is-whole-or-absent',
      without: 'undone-work-leaves-nothing',
    },
    'leader-election',
    { file: HEALTH, find: 'failure ??= { error };', replace: '' }
  ),
]);
