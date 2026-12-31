import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type {
  Contents,
  Row,
  Table,
} from '@product/command-contents-harness/database';
import { short } from '@product/command-contents-harness/row-difference';
import type { Breach } from '@product/command-scenarios-harness/cases';
import { reportTo } from '@product/command-scenarios-harness/cases';
import { isToldToNobody } from '@product/question-scenarios-harness/news';
import { keyOf } from '@product/question-scenarios-harness/questions';
import {
  MINUTES_WITHOUT_NEWS,
  MINUTES_WITHOUT_NUMBERS,
} from './app-checkpoints';
import { wrongIn } from './app-views';
import type { AppWorld, Checkpoint, Errand, View } from './app-world';

type AppRule = SystemInvariant<AppWorld>;

const STEP = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
} as const;

function atEveryCheckpoint(
  claim: string,
  breachIn: (checkpoint: Checkpoint, world: AppWorld) => Breach
): Required<Pick<AppRule, 'check'>> {
  const judged = new WeakMap<AppWorld, number>();
  return {
    check: ({ surface: world }) => {
      const { checkpoints } = world.apps;
      const from = judged.get(world) ?? 0;
      judged.set(world, checkpoints.length);
      for (const checkpoint of checkpoints.slice(from))
        reportTo(claim, breachIn(checkpoint, world));
    },
  };
}

function outdated({ views }: Checkpoint): Breach {
  for (const view of views) {
    const breach = wrongIn(view);
    if (breach !== null) return breach;
  }
  return null;
}

type Given = { readonly table: string; readonly id: string };

const givenIn = ({ current }: View): readonly Given[] =>
  Object.entries(current.tables).flatMap(([table, rows]) =>
    rows.map(({ id }) => ({ table, id: String(id) }))
  );

const isLive = (row: Row | undefined): boolean =>
  row !== undefined && (row['deleted_at'] ?? null) === null;

function keptSince(before: View, now: View, contents: Contents): Breach {
  const { asked, device, rows, current } = now;
  const kept = givenIn(before).find(
    ({ table, id }) =>
      isLive(rows.get(table)?.get(id)) &&
      !isLive(contents.get(table)?.get(id)) &&
      !current.tables[table]?.some((row) => row['id'] === id)
  );
  return kept === undefined
    ? null
    : {
        place: `${asked.question} ${kept.table}`,
        text: `${device.name} still has ${kept.table} ${kept.id} for ${asked.question} ${JSON.stringify(asked.params)}`,
      };
}

function keptAfterItWasGone(
  { views, contents }: Checkpoint,
  { apps }: AppWorld
): Breach {
  const placeOf = ({ device, asked }: View): string =>
    `${device.name} ${keyOf(asked)}`;
  const nowAt = new Map(views.map((view) => [placeOf(view), view]));
  for (const before of apps.checkpoints.flatMap(({ views: all }) => all)) {
    const now = nowAt.get(placeOf(before));
    const breach = now ? keptSince(before, now, contents) : null;
    if (breach !== null) return breach;
  }
  return null;
}

const OWN_BOOKS = /^sync_engine_/;

const strangersIn = (held: Table, known: ReadonlySet<string>) =>
  [...held].filter(([id, row]) => isLive(row) && !known.has(id));

function invented({ holdings }: Checkpoint, { apps }: AppWorld): Breach {
  for (const { device, rows } of holdings)
    for (const [table, held] of rows) {
      const known = OWN_BOOKS.test(table) ? null : apps.everKnown.get(table);
      const [id, row] =
        (known ? strangersIn(held, known) : []).find(
          ([, stranger]) => !isToldToNobody(table, stranger, device.member)
        ) ?? [];
      if (row !== undefined)
        return {
          place: table,
          text: `${device.name} has ${table} ${String(id)}, which was never anywhere else: ${short(JSON.stringify(row))}`,
        };
    }
  return null;
}

const VALUES = /[0-9a-f]{8}-[0-9a-f-]{27}|\d+/g;

function ownFailure(_checkpoint: Checkpoint, { apps }: AppWorld): Breach {
  const [first] = apps.ownFailures;
  return first === undefined
    ? null
    : {
        place: short(first.message.replaceAll(VALUES, '#')),
        text: `the app of ${first.device.name}: ${short(first.message)}`,
      };
}

function isUnheard({ outcome, app, device }: Errand, at: Checkpoint): boolean {
  if (app.life.isOver || outcome.kind === 'told') return false;
  return (
    outcome.kind === 'fails' ||
    at.standings.some((standing) => standing.device === device)
  );
}

function unfinished(checkpoint: Checkpoint): Breach {
  const { standings, errands } = checkpoint;
  const errand = errands.find((one) => isUnheard(one, checkpoint));
  if (errand !== undefined) {
    const { outcome, device, name } = errand;
    return {
      place: name,
      text: `${device.name} gives ${name}: ${outcome.kind === 'fails' ? String(outcome.error) : 'no answer'}`,
    };
  }
  const waiting = standings.find(({ pending }) => pending > 0);
  if (waiting !== undefined)
    return {
      place: 'a save waits',
      text: `${String(waiting.pending)} saves wait on ${waiting.device.name}`,
    };
  const deaf = standings.find(({ isConnected }) => !isConnected);
  return deaf === undefined
    ? null
    : {
        place: 'no connection',
        text: `${deaf.device.name} hears nothing from the server`,
      };
}

function failure(_checkpoint: Checkpoint, { apps }: AppWorld): Breach {
  const [first] = apps.failures;
  return first === undefined
    ? null
    : { place: 'work after an answer', text: first };
}

export const APP_INVARIANTS: readonly AppRule[] = [
  {
    ...STEP,
    id: 'apps.show-what-is-true',
    contract: `As soon as everything has arrived, every open app shows exactly what a freshly started server would answer; where no news tells of a change, ${MINUTES_WITHOUT_NEWS} minutes later, and where the hub could not say how far the changes are, ${MINUTES_WITHOUT_NUMBERS} minutes later. The new name or picture of a stranger is shown once their page opens again after the time that its question states.`,
    guarantee: 'eventual',
    scope:
      'every question of every open app that is online and in the foreground, without the rows of which the product says that a device hears another way',
    severity: 'critical',
    evidence: 'the rows and answers in the app and what a fresh server answers',
    basis: 'platform/sync-engine/specs/notes-arrive-quickly.feature',
    trust: 'proven',
    ...atEveryCheckpoint('an app shows something that is not true', outdated),
  },
  {
    ...STEP,
    id: 'apps.forget-what-is-gone',
    contract:
      'As soon as everything has arrived, no open app still has a row that no longer exists.',
    guarantee: 'eventual',
    scope: 'rows that an earlier answer to a question that is still open had',
    severity: 'high',
    evidence: 'the row in the app and in the database of the server',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...atEveryCheckpoint(
      'an app keeps something that is gone',
      keptAfterItWasGone
    ),
  },
  {
    ...STEP,
    id: 'apps.invent-nothing',
    contract:
      'As soon as everything has arrived, no app has a row that exists nowhere else.',
    guarantee: 'eventual',
    scope:
      'every row in the database of every open app that the server tells somebody about',
    severity: 'high',
    evidence: 'the row in the app and every row the server ever had',
    basis: 'platform/sync-engine/specs/notes-saved-once.feature',
    trust: 'proven',
    ...atEveryCheckpoint('an app has a row that nobody else knows', invented),
  },
  {
    ...STEP,
    id: 'apps.work-without-failures',
    contract:
      'An app has no failure of its own: whatever goes wrong comes from the network or from the server.',
    guarantee: 'safety',
    scope: 'everything the engine of an open app reports',
    severity: 'critical',
    evidence: 'the failures that the engine reports about itself',
    basis: 'platform/sync-engine/specs/notes-arrive-quickly.feature',
    trust: 'proven',
    ...atEveryCheckpoint('an app fails on its own', ownFailure),
  },
  {
    ...STEP,
    timing: 'settled',
    id: 'apps.finish-what-was-asked',
    contract:
      'As soon as an app has a connection, it hears from the server and every command gets its answer.',
    guarantee: 'liveness',
    scope: 'every command that somebody gave in an open app',
    severity: 'critical',
    evidence: 'the commands without an answer and the saves that wait',
    basis: 'platform/sync-engine/specs/notes-arrive-quickly.feature',
    trust: 'proven',
    ...atEveryCheckpoint('an app does not finish', unfinished),
  },
  {
    ...STEP,
    id: 'apps.work-after-an-answer-succeeds',
    contract:
      'Whatever the server still does after an answer and in the background succeeds.',
    guarantee: 'eventual',
    scope: 'every request that no fault meets',
    severity: 'high',
    evidence: 'the errors of the work after an answer',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...atEveryCheckpoint('the server fails after its answer', failure),
  },
];
