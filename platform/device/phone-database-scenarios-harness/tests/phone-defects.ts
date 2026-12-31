import { present } from '@platform/assert-shared/present';
import type { Edit } from '@platform/browser-model-harness/edited-source';
import { edited } from '@platform/browser-model-harness/edited-source';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { bundlePhoneScript, phoneTarget } from '../src/phone-target';
import { PHONE_DATABASE_TARGETS } from '../src/targets';

const PHONE = 'phone-database/app';
const CLIENT = 'device-capacitor-client/src/wall-capacitor-sqlite.ts';
const TRANSACTION = 'device-capacitor-client/src/sqlite-transaction.ts';
const ORDER = 'sql-client-shared/src/write-order.ts';
const HEALTH = 'sql-client-sqlite-shared/src/transaction-health.ts';

const correct = present(PHONE_DATABASE_TARGETS[0], PHONE);

type Breaks = { readonly rule: string; readonly without: string };

async function defect(
  name: string,
  breaks: string | Breaks,
  edit: Edit
): Promise<KnownDefect> {
  const script = await bundlePhoneScript([edited(edit)]);
  const { rule, without } =
    typeof breaks === 'string' ? { rule: breaks, without: 'none' } : breaks;
  return {
    name,
    breaks: `browser-database.${rule}`,
    faulty: phoneTarget({
      id: `${PHONE}@${name}`,
      script,
      without: `browser-database.${without}`,
    }),
    correct,
  };
}

const goesOn: KnownDefect = {
  name: 'goes-on-after-a-failed-statement',
  breaks: 'browser-database.a-transaction-is-whole-or-absent',
  faulty: phoneTarget({
    id: `${PHONE}@goes-on-after-a-failed-statement`,
    script: await bundlePhoneScript(),
    habits: { goesOnAfterFailure: true },
  }),
  correct,
};

export const PHONE_DEFECTS: readonly KnownDefect[] = [
  goesOn,
  ...(await Promise.all([
    defect('takes-late-statements', 'nobody-slips-into-a-transaction', {
      file: TRANSACTION,
      find: `    if (this.refusal !== null) throw this.refusal;
    this.health.assertAccepts(statement);`,
      replace: '    this.health.assertAccepts(statement);',
    }),
    defect('interrupts-a-commit', 'the-code-keeps-its-own-rules', {
      file: TRANSACTION,
      find: 'if (this.refusal !== null) return;',
      replace: '',
    }),
    defect('forgets-who-came-first', 'a-tab-keeps-its-order', {
      file: ORDER,
      find: "running.has('transaction') ? undefined : waiting[0]",
      replace:
        "running.has('transaction') ? waiting.find(({ kind }) => kind === 'save') : waiting[0]",
    }),
    defect('believes-every-commit', 'saved-work-stays', {
      file: TRANSACTION,
      find: 'this.health.assertMayCommit();',
      replace: '',
    }),
    defect('stays-failed-after-going-back', 'calm-requests-succeed', {
      file: HEALTH,
      find: 'if (GOES_BACK.test(statement)) failure = null;',
      replace: '',
    }),
    defect('keeps-a-refused-transaction', 'every-tab-works-again', {
      file: TRANSACTION,
      find: `    await this.statements.execRun('ROLLBACK', []).catch(() => undefined);`,
      replace: '',
    }),
    defect('ignores-an-earlier-page', 'every-tab-works-again', {
      file: CLIENT,
      find: `    await this.execRun('ROLLBACK', []).catch(() => undefined);`,
      replace: '',
    }),
    defect('opens-only-once', 'every-tab-works-again', {
      file: CLIENT,
      find: `      this.isConnected = false;
      await this.plugin.reset({ dbName: this.dbName });`,
      replace: '      await this.plugin.reset({ dbName: this.dbName });',
    }),
    defect('answers-with-older-rows', 'a-look-shows-what-was-saved', {
      file: CLIENT,
      find: '    return this.read<T>(q.sql, q.values);',
      replace: `    const older = this.latest;
    this.latest = this.read<T>(q.sql, q.values);
    this.latest.catch(() => undefined);
    return older ?? this.latest;`,
    }),
    defect('starts-every-page-afresh', 'a-readable-file-is-never-erased', {
      file: CLIENT,
      find: '    await this.plugin.open({ dbName: this.dbName });',
      replace: '    await this.plugin.reset({ dbName: this.dbName });',
    }),
    defect('resets-nothing', 'a-reset-leaves-nothing', {
      file: CLIENT,
      find: '      await this.plugin.reset({ dbName: this.dbName });',
      replace: `      await this.plugin.close({ dbName: this.dbName });
      await this.plugin.open({ dbName: this.dbName });`,
    }),
    defect('never-hears-of-a-refusal', 'every-request-is-answered', {
      file: CLIENT,
      find: `      mode: 'run',
    });`,
      replace: `      mode: 'run',
    }).catch(() => Promise.withResolvers().promise);`,
    }),
    defect('keeps-what-was-given-up', 'undone-work-leaves-nothing', {
      file: TRANSACTION,
      find: '      await this.undo();',
      replace: '      await this.sendCommit().catch(() => undefined);',
    }),
    defect('saves-twice', 'work-happens-once', {
      file: CLIENT,
      find: '    return this.save(q.sql, q.values);',
      replace: `    return this.save(q.sql, q.values).then(() => this.save(q.sql, q.values));`,
    }),
    defect('leaves-out-what-is-empty', 'every-tab-shows-the-same', {
      file: CLIENT,
      find: '  if (!hasBlob) return raw;',
      replace: `  if (!hasBlob)
    return Object.fromEntries(
      Object.entries(raw).filter(([, value]) => value !== null)
    );`,
    }),
    defect('keeps-the-database-awake', 'nothing-stays-behind', {
      file: CLIENT,
      find: '    await this.undoWhatAnEarlierPageLeftOpen();',
      replace: `    await this.undoWhatAnEarlierPageLeftOpen();
    setInterval(() => this.execQuery('SELECT 1', []).catch(() => 0), 5_000);`,
    }),
  ])),
];
