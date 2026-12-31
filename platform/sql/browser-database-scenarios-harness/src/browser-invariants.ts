import { keptContracts } from '@platform/storage-scenarios-harness/kept-contracts';
import type { Rule, World } from './browser-world';
import { judgeWork } from './judge-work';

const DATABASE_CONTRACTS =
  'platform/sql/browser-database-scenarios-harness/tests/browser-contracts.test.ts';
const CLIENT_TESTS = 'platform/sql/sql-client-sqlite-web-client/tests';
const SHARED_TESTS = 'platform/sql/sql-client-sqlite-web-shared/tests';

type Contracts = Parameters<typeof keptContracts<World, Rule>>[1];

const CONTRACTS: Contracts = [
  {
    rule: 'one worker',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.one-worker-has-the-file-open',
    contract:
      'At most one worker of the whole browser has the database file open.',
    scope: 'the database file',
    severity: 'critical',
    evidence: 'the number of workers',
    basis: `${CLIENT_TESTS}/opfs-close.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'erased',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.a-readable-file-is-never-erased',
    contract:
      'What the database file holds stays in it until somebody asks for a reset, or the file is damaged or removed.',
    scope: 'every row in the file, between two moments',
    severity: 'critical',
    evidence: 'the number of rows that are gone',
    basis: `${CLIENT_TESTS}/full-store-keeps-unsent-work.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'saved',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.saved-work-stays',
    contract:
      'Work that was reported as saved is in the file, whatever happens to tabs, workers and the browser afterwards.',
    scope: 'every piece of work since the last loss',
    severity: 'critical',
    evidence: 'the work that is missing',
    basis: 'product/spaces/specs/space-needs-connection.feature',
    trust: 'proven',
  },
  {
    rule: 'whole',
    timing: 'step',
    guarantee: 'transaction',
    id: 'browser-database.a-transaction-is-whole-or-absent',
    contract:
      'All parts of a transaction are in the file, or none, and nobody ever reads a half.',
    scope: 'every transaction, in the file and in every read',
    severity: 'critical',
    evidence: 'the transaction and how many parts it has',
    basis: `${CLIENT_TESTS}/pipelined-transaction.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'apart',
    timing: 'step',
    guarantee: 'transaction',
    id: 'browser-database.nobody-slips-into-a-transaction',
    contract:
      'Between the first read of a transaction and its end nobody else writes.',
    scope: 'every transaction in the file',
    severity: 'critical',
    evidence: 'the transaction and what came between',
    basis: `${SHARED_TESTS}/worker-transaction-isolation.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'undone',
    timing: 'step',
    guarantee: 'transaction',
    id: 'browser-database.undone-work-leaves-nothing',
    contract:
      'A transaction that was given up, or in which one statement failed, leaves nothing behind.',
    scope: 'every transaction that never succeeded',
    severity: 'critical',
    evidence: 'the transaction and its rows',
    basis: `${CLIENT_TESTS}/pipelined-transaction.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'once',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.work-happens-once',
    contract:
      'Work that was asked for once takes effect at most once, also when its answer was lost.',
    scope: 'every piece of work, in the file and in every read',
    severity: 'high',
    evidence: 'the work that is there twice',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'order',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.a-tab-keeps-its-order',
    contract:
      'What one tab saves takes effect in the order it asked for. Only what a person does may overtake transactions of the background.',
    scope: 'every two pieces of saved work of one page',
    severity: 'high',
    evidence: 'the two pieces of work',
    basis: `${CLIENT_TESTS}/write-ahead-of-queued-reads.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'look',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.a-look-shows-what-was-saved',
    contract:
      'A read shows all work, of every tab, that was reported as saved before the read was asked for.',
    scope: 'every read',
    severity: 'high',
    evidence: 'the work that the read does not show',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'reset',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.a-reset-leaves-nothing',
    contract:
      'After a reset, or after the storage was cleared, nothing that was saved before comes back.',
    scope: 'all work before the reset, in the file and in every read',
    severity: 'high',
    evidence: 'the work that came back',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'echo',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.own-changes-are-not-announced',
    contract:
      'A page hears only of changes that others made, and once of each. What it did itself is not announced to it.',
    scope:
      'every announcement that names who made the change; a page that lets go of the database and comes back while a change is announced may hear of it twice',
    severity: 'medium',
    evidence: 'how many changes the page heard of and how many there were',
    basis: `${CLIENT_TESTS}/external-change-isolation.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'code',
    timing: 'step',
    guarantee: 'safety',
    id: 'browser-database.the-code-keeps-its-own-rules',
    contract:
      'No assertion of the client, the broker or the workers fails, whatever happens around them.',
    scope: 'every page and worker',
    severity: 'high',
    evidence: 'the assertion',
    basis: 'AGENTS.md',
    trust: 'proven',
  },
  {
    rule: 'pace',
    timing: 'step',
    guarantee: 'resource',
    id: 'browser-database.nobody-tries-without-a-pause',
    contract:
      'However long the database cannot be opened, the open pages together start at most forty workers within one second, and at most ten within a second that begins a second after anybody did anything and after every busy page and worker was free again.',
    scope: 'all workers of the browser',
    severity: 'high',
    evidence: 'that more workers were started',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'left page',
    timing: 'step',
    guarantee: 'resource',
    id: 'browser-database.a-left-page-lets-go',
    contract:
      'A page that was left, or was told that it will be frozen, has no worker that still has the database open. The browser may keep such a page as it is for a long time.',
    scope: 'every page that waits in the history or in the background',
    severity: 'critical',
    evidence: 'the page whose worker still has the file',
    basis: `${CLIENT_TESTS}/shared-worker-transport.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'answered',
    timing: 'settled',
    guarantee: 'liveness',
    id: 'browser-database.every-request-is-answered',
    contract:
      'Once the troubles are over every request of an open page succeeds or fails within two minutes, and ten seconds more for every transaction that its tab gave up on.',
    scope: 'every request of an open page',
    severity: 'high',
    evidence: 'the requests that still wait',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'works',
    timing: 'settled',
    guarantee: 'recovery',
    id: 'browser-database.every-tab-works-again',
    contract:
      'Once the troubles are over every open tab, and a new one, can save and read without a reload.',
    scope: 'every open tab and a new one',
    severity: 'critical',
    evidence: 'the pages that cannot save',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'views',
    timing: 'settled',
    guarantee: 'eventual',
    id: 'browser-database.every-tab-shows-the-same',
    contract:
      'A page that reads again after its own work and after every announcement shows what the file has.',
    scope: 'every open tab',
    severity: 'high',
    evidence: 'the page, what it shows and what the file has',
    basis: `${CLIENT_TESTS}/external-change-isolation.test.ts`,
    trust: 'proven',
  },
  {
    rule: 'left behind',
    timing: 'settled',
    guarantee: 'resource',
    id: 'browser-database.nothing-stays-behind',
    contract:
      'Twelve seconds after a page let go of the database it has no timer, lock, channel or worker left, also when work still waited.',
    scope: 'every page that let go',
    severity: 'medium',
    evidence: 'what is left and whose it is',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
  {
    rule: 'served',
    timing: 'step',
    guarantee: 'liveness',
    id: 'browser-database.calm-requests-succeed',
    contract:
      'While nothing disturbs the browser, and a minute after the last disturbance, every request of a page succeeds within five seconds, also while the page is still starting. Another tab that closes, reloads, moves on or is ended by the system is no disturbance.',
    scope:
      'every request but a transaction that was given up or that holds a wrong statement, a look at a table that nobody has created yet, a change whose last step had reached the database when another tab left or was on its way to a tab the system ended, and an urgent change that was about to complete while its page had more to save',
    severity: 'high',
    evidence: 'the request and why it failed, or how long it waited',
    basis: DATABASE_CONTRACTS,
    trust: 'proven',
  },
];

const ONLY_IN_BROWSERS: ReadonlySet<Rule> = new Set<Rule>([
  'one worker',
  'echo',
  'pace',
  'left page',
]);

function judgedBy(contracts: Contracts) {
  return keptContracts(
    {
      domain: 'persistence',
      findingsOf: ({ findings }: World) => findings,
      judge: judgeWork,
    },
    contracts
  );
}

export const BROWSER_INVARIANTS = judgedBy(CONTRACTS);

export const PHONE_INVARIANTS = judgedBy(
  CONTRACTS.filter(({ rule }) => !ONLY_IN_BROWSERS.has(rule))
);
